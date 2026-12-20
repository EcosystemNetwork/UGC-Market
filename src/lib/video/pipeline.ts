import "server-only";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { audit } from "../audit";
import { currentSections } from "../sections";
import { styleLabel } from "../models";
import { getProvider } from "../ai/provider";
import { SYSTEM_BASE, describeInput } from "../ai/prompts";
import { loadContext } from "../ai/pipeline";
import { ADAPT_SYSTEM, AdaptedScriptSchema, CLIP_SECONDS, buildClipPrompt, buildProductFramePrompt, enforcePresenterRules, mockAdapt, pickClipSeconds, wrapText, type AdaptedScript, type Script } from "./compose";
import { concat, endCard, extractAudio, finishClip, portraitFrame, probe, replaceAudio } from "./ffmpeg";
import { getVoiceEngine } from "../voice/elevenlabs";
import { findPreset } from "../voice/presets";
import { getPreviewProvider, getVideoProvider } from "./provider";
import { MAX_VIDEO_SHOTS, refundVideoCredit, type VideoBilling } from "../plans";
import { downloadImage } from "./fetch";
import { TEMPLATE_SYSTEM, findTemplate, mockFromTemplate, templateBrief } from "./templates";
import { imageList, uploadFile, uploadName } from "../uploads";
import { copyStoredTo, moveToBucket, type Stored } from "../storage";
import { finishGeneration } from "../generations";

export const VIDEO_STAGE_LABELS: Record<string, string> = {
  prepare: "Preparing the presenter and product",
  frame: "Putting your product in the presenter's hands",
  adapt: "Adapting the script for an AI presenter",
  clips: "Generating video clips",
  assemble: "Editing: captions, product, end card",
  done: "Complete",
};

/** Always burned into every frame. Generated presenters are openly AI (FTC 16 CFR 465, platform AI-content rules). */
export const AI_LABEL = "AI-generated";

/**
 * A render comes either from a generated campaign script (`scriptIndex`) or from the Studio:
 * a video template plus the brand's own prompt (`templateKey`, `prompt`).
 * `voice` is a voice preset key; absent = the video model's own voice.
 * `productImage` picks one of the campaign's product images; absent = the first one.
 */
export type VideoInput = {
  scriptIndex?: number;
  templateKey?: string;
  prompt?: string;
  productImage?: string;
  modelId: string;
  style: string;
  voice?: string;
  /** How this render is paid for. "preview" renders a free still-image preview. */
  billing?: VideoBilling;
};
export type VideoOutput = {
  /** A free preview: still image, captions and timing, no video model. */
  preview?: boolean;
  /** Product shots start from a generated frame of the presenter holding the real product. */
  productInFrame?: boolean;
  /** Why the real product couldn't be put in frame (the photo is overlaid instead). */
  productNote?: string;
  scriptTitle?: string;
  /** Studio renders: the template used and the brand's prompt. */
  templateKey?: string;
  prompt?: string;
  modelName?: string;
  style?: string;
  provider?: string;
  speaks?: boolean;
  /** Set when the presenter speaks in a chosen ElevenLabs voice preset. */
  voice?: string;
  /** Why some clips kept the video model's own voice. */
  voiceNote?: string;
  adapted?: AdaptedScript;
  clipsDone?: number;
  clipsTotal?: number;
  estimatedCents?: number;
  file?: string; // relative to the storage root
  seconds?: number;
  bytes?: number;
};

export function storageRoot() {
  return path.resolve(process.env.VIDEO_STORAGE_DIR || path.join(process.cwd(), "storage", "videos"));
}

/** Absolute path of a finished video, refusing anything that escapes the storage root. */
export function videoPath(rel: string): string | null {
  const root = storageRoot();
  const p = path.resolve(root, rel);
  return p.startsWith(root + path.sep) ? p : null;
}

/** Where a finished video is stored (disk path and bucket key), or null for an invalid path. */
export function videoFile(rel: string): Stored | null {
  const local = videoPath(rel);
  return local ? { key: `videos/${rel}`, local } : null;
}

/** Video renders run longer than text jobs; fail ones left running by a restart. */
export async function reapStaleVideoJobs(campaignId: string) {
  const cutoff = new Date(Date.now() - 45 * 60 * 1000);
  await db.aIJob.updateMany({
    where: { campaignId, jobType: "video", status: { in: ["queued", "running"] }, createdAt: { lt: cutoff } },
    data: { status: "failed", errorMessage: "The render was interrupted (server restart or timeout). Retry it.", finishedAt: new Date() },
  });
}

/** Run tasks with at most `limit` in flight. */
async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i], i);
      }
    }),
  );
}

/** Render one finished video for a job. Never throws; records failures on the job. */
export async function runVideoRender(jobId: string) {
  const job = await db.aIJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "queued") return;
  const input = job.inputData as VideoInput;
  const out: VideoOutput = {};
  const save = (data: Prisma.AIJobUpdateInput) => db.aIJob.update({ where: { id: jobId }, data: { ...data, outputData: out as Prisma.InputJsonValue } });
  const work = await mkdtemp(path.join(os.tmpdir(), "ugc-video-"));

  try {
    const preview = input.billing === "preview";
    const provider = preview ? getPreviewProvider() : getVideoProvider();
    out.preview = preview || !provider.speaks;
    out.provider = provider.label;
    out.speaks = provider.speaks;
    await save({ status: "running", stage: "prepare", progress: 3, provider: provider.id });

    // ---- load script, presenter, product
    const { campaign, brand, input: campaignInput } = await loadContext(job.campaignId);
    const secs = await currentSections(job.campaignId);
    const template = input.templateKey ? findTemplate(input.templateKey) : undefined;
    if (input.templateKey && !template) throw new Error("That video template no longer exists. Pick another template.");
    let script: Script | undefined;
    if (template) {
      out.scriptTitle = template.name;
      out.templateKey = template.key;
      out.prompt = input.prompt ?? "";
    } else {
      const scripts = (secs.scripts?.content as { scripts?: Script[] } | undefined)?.scripts ?? [];
      script = scripts[input.scriptIndex ?? -1];
      if (!script) throw new Error("That script no longer exists. Pick a script and render again.");
      out.scriptTitle = script.title;
    }

    const model = await db.ugcModel.findUnique({ where: { id: input.modelId }, include: { styles: true } });
    const styleRow = model?.styles.find((s) => s.style === input.style);
    if (!model || !styleRow?.previewUrl) throw new Error("The presenter or style is no longer available.");
    out.modelName = model.name;
    out.style = styleLabel(input.style);

    const personaRaw = path.join(work, "persona-src");
    // A brand's own model is a private upload; roster images are public links.
    const ownImage = model.ownerOrgId === job.organizationId ? uploadName(styleRow.previewUrl) : null;
    const ownFile = ownImage ? uploadFile(job.organizationId, ownImage) : null;
    if (!(ownFile ? await copyStoredTo(ownFile, personaRaw) : await downloadImage(styleRow.previewUrl, personaRaw))) throw new Error("Couldn't load the presenter image. Try another presenter.");
    const persona = path.join(work, "persona.jpg");
    await portraitFrame(personaRaw, persona);

    // The chosen product image (an upload or a link), else the first one on the campaign.
    const images = imageList(campaignInput.product.images);
    const productRef = input.productImage && images.includes(input.productImage) ? input.productImage : images[0];
    let productImage: string | null = null;
    if (productRef) {
      const p = path.join(work, "product-src");
      const upload = uploadName(productRef);
      const stored = upload ? uploadFile(job.organizationId, upload) : null;
      if (stored) productImage = (await copyStoredTo(stored, p)) ? p : null;
      else if (await downloadImage(productRef, p)) productImage = p;
    }

    // ---- adapt the script for an openly-AI presenter
    await save({ stage: "adapt", progress: 8 });
    const quality = secs.quality?.content as { complianceFlags?: unknown; requiredDisclosures?: unknown } | undefined;
    const shared = [
      describeInput(campaignInput, brand),
      quality ? `## Compliance review of this campaign\n${JSON.stringify({ complianceFlags: quality.complianceFlags, requiredDisclosures: quality.requiredDisclosures })}` : "",
      `## Presenter\n${model.name}: ${model.bio}\nVoice: ${model.voice ?? "natural"}`,
    ];
    const written = template
      ? await getProvider().structured({
          stage: "video script",
          schema: AdaptedScriptSchema,
          system: `${SYSTEM_BASE}\n\n${ADAPT_SYSTEM}\n\n${TEMPLATE_SYSTEM}`,
          prompt: [...shared, templateBrief(template, input.prompt ?? "")].filter(Boolean).join("\n\n"),
          mock: () =>
            mockFromTemplate(
              template,
              {
                product: campaignInput.product.name,
                description: campaignInput.product.description,
                benefits: campaignInput.product.benefits,
                problems: campaignInput.audience.problems,
                audience: campaignInput.audience.personas || campaignInput.audience.demographics,
                cta: campaignInput.audience.desiredBehavior,
              },
              input.prompt ?? "",
            ),
          effort: "low",
        })
      : await getProvider().structured({
          stage: "video script",
          schema: AdaptedScriptSchema,
          system: `${SYSTEM_BASE}\n\n${ADAPT_SYSTEM}`,
          prompt: [...shared, `## Script to adapt\n${JSON.stringify(script)}`].filter(Boolean).join("\n\n"),
          mock: () => mockAdapt(script!),
          effort: "low",
        });
    // Backstop for both Claude and the offline writer: no personal-use, results or unsupported claims.
    const adapted = enforcePresenterRules(
      written,
      { name: campaignInput.product.name, benefits: campaignInput.product.benefits, description: campaignInput.product.description },
      MAX_VIDEO_SHOTS,
    );
    out.adapted = adapted;
    const shots = adapted.shots.filter((s) => s.line.trim());
    if (!shots.length) throw new Error("The adapted script has no spoken lines.");
    const seconds = shots.map((s) => pickClipSeconds(s.line));
    out.clipsTotal = shots.length;
    out.clipsDone = 0;
    out.estimatedCents = Math.round(seconds.reduce((a, b) => a + b, 0) * provider.centsPerSecond);

    // ---- put the real product in the presenter's hands for product shots
    let productFrame: string | null = null;
    if (provider.composeFrame && productImage && shots.some((s) => s.showProduct)) {
      await save({ stage: "frame", progress: 11 });
      try {
        const raw = path.join(work, "product-frame-src");
        const cost = await provider.composeFrame({
          personaPath: persona,
          productPath: productImage,
          outPath: raw,
          prompt: buildProductFramePrompt({
            style: input.style,
            styleLabel: styleLabel(input.style),
            productName: campaignInput.product.name,
            setting: template?.setting ?? "",
          }),
        });
        productFrame = path.join(work, "product-frame.jpg");
        await portraitFrame(raw, productFrame);
        out.productInFrame = true;
        out.estimatedCents += cost ?? provider.frameCents ?? 0;
      } catch (e) {
        // Not worth failing the render: fall back to overlaying the product photo.
        console.error("[video] product frame", jobId, e);
        productFrame = null;
        out.productNote = `Couldn't put the product in the presenter's hands (${(e as Error).message.slice(0, 160)}), so the product photo is shown as an overlay instead.`;
      }
    }
    // The voice preset the brand picked, so the presenter sounds the same in every clip.
    const preset = input.voice ? findPreset(input.voice) : null;
    if (input.voice && !preset) throw new Error("That voice preset is no longer available. Pick another voice.");
    const voiceId = preset?.voiceId ?? null;
    const voices = voiceId ? getVoiceEngine() : null;
    if (preset && !voices) throw new Error("Voice presets need ELEVENLABS_API_KEY on the server.");
    if (preset) {
      out.voice = `${preset.label} (ElevenLabs)`;
      out.speaks = true;
    }
    const voiceFailures: string[] = [];
    await save({ stage: "clips", progress: 15 });

    // ---- generate clips (in parallel, capped) and finish each one
    const finished: string[] = new Array(shots.length);
    await pool(shots, Number(process.env.VIDEO_CONCURRENCY ?? 3), async (shot, i) => {
      const raw = path.join(work, `raw-${i}.mp4`);
      // Offline preview has no speech: speak the line first, then size the clip to fit it.
      let tts: string | null = null;
      let clipSeconds = seconds[i];
      if (voices && voiceId && !provider.speaks) {
        try {
          const file = path.join(work, `tts-${i}.mp3`);
          await voices.speak(voiceId, shot.line, file);
          const said = (await probe(file)).seconds;
          clipSeconds = CLIP_SECONDS.find((s) => s >= said + 0.4) ?? 8;
          tts = file;
        } catch (e) {
          console.error("[video] voice", jobId, i, e);
          voiceFailures.push(`clip ${i + 1}: ${(e as Error).message}`);
        }
      }
      const inFrame = Boolean(shot.showProduct && productFrame);
      const cost = await provider.renderClip({
        imagePath: inFrame ? productFrame! : persona,
        seconds: clipSeconds,
        outPath: raw,
        prompt: buildClipPrompt({
          look: model.look,
          voice: model.voice,
          style: input.style,
          styleLabel: styleLabel(input.style),
          line: shot.line,
          visual: shot.visual,
          showProduct: shot.showProduct,
          productName: campaignInput.product.name,
          productInFrame: inFrame,
        }),
      });
      // Replace this clip's estimate with the real price when the provider reports it.
      if (typeof cost === "number") out.estimatedCents = Math.round((out.estimatedCents ?? 0) + cost - seconds[i] * provider.centsPerSecond);
      let source = raw;
      if (voices && voiceId) {
        const voiced = path.join(work, `voiced-${i}.mp4`);
        try {
          if (tts) {
            await replaceAudio(raw, tts, voiced);
            source = voiced;
          } else if ((await probe(raw)).hasAudio) {
            // Re-voice the model's speech: timing is kept, so the lip sync still matches.
            const wav = path.join(work, `speech-${i}.wav`);
            const mp3 = path.join(work, `revoiced-${i}.mp3`);
            await extractAudio(raw, wav);
            await voices.revoice(voiceId, wav, mp3);
            await replaceAudio(raw, mp3, voiced);
            source = voiced;
          }
        } catch (e) {
          // The clip is already paid for: keep it with its own audio rather than fail the render.
          console.error("[video] voice", jobId, i, e);
          voiceFailures.push(`clip ${i + 1}: ${(e as Error).message}`);
        }
      }
      const done = path.join(work, `clip-${i}.mp4`);
      await finishClip({
        input: source,
        output: done,
        workDir: work,
        index: i,
        caption: wrapText(shot.line, 26),
        headline: wrapText(shot.onScreenText, 22, 2),
        productImage: shot.showProduct && !inFrame ? productImage : null,
        label: AI_LABEL,
      });
      finished[i] = done;
      out.clipsDone = (out.clipsDone ?? 0) + 1;
      await save({ progress: 15 + Math.round((70 * out.clipsDone) / shots.length) });
    });

    if (voiceFailures.length) out.voiceNote = `Couldn't use the chosen voice for ${voiceFailures.join("; ")}`.slice(0, 400);

    // ---- end card + join
    await save({ stage: "assemble", progress: 88 });
    const card = path.join(work, "end.mp4");
    await endCard({ output: card, workDir: work, cta: wrapText(adapted.cta || script?.closingCta || "", 24, 5), brand: brand.name, productImage, label: AI_LABEL });
    const rel = path.join(job.organizationId, `${job.id}.mp4`);
    const dest = videoPath(rel);
    if (!dest) throw new Error("Invalid storage path.");
    await mkdir(path.dirname(dest), { recursive: true });
    await concat([...finished, card], dest, work);
    out.file = rel;
    out.seconds = Math.round((await probe(dest)).seconds * 10) / 10;
    out.bytes = (await stat(dest)).size;
    // The render is already paid for: if the bucket is down, keep serving it from disk.
    await moveToBucket(videoFile(rel)!, "video/mp4").catch((e) => console.error("[video] upload to storage", jobId, e));

    await save({ status: "succeeded", stage: "done", progress: 100, finishedAt: new Date() });
    await audit(job.organizationId, null, "video.rendered", "campaign", campaign.id);
  } catch (e) {
    console.error("[video]", jobId, e);
    await save({ status: "failed", errorMessage: (e as Error).message.slice(0, 500), finishedAt: new Date() }).catch(() => {});
    // A failed final doesn't cost the brand: plan renders aren't counted, and a spent credit comes back.
    if (input.billing === "credit") await refundVideoCredit(job.organizationId).catch((err) => console.error("[video] refund", jobId, err));
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
    await finishGeneration(jobId);
  }
}
