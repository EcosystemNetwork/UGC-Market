import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { startGeneration } from "@/lib/generations";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { DEFAULT_VIDEO_SECONDS, formatSeconds, getUsage, MAX_VIDEO_SECONDS, MIN_VIDEO_SECONDS, reserveVideo } from "@/lib/plans";
import { getProvider } from "@/lib/ai/provider";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { isModelStyle } from "@/lib/models";
import { reapStaleVideoJobs, runVideoRender, type VideoInput } from "@/lib/video/pipeline";
import { finalsAvailable } from "@/lib/video/provider";
import { toVideo } from "@/lib/video/view";
import { getVoiceEngine } from "@/lib/voice/elevenlabs";
import { findPreset } from "@/lib/voice/presets";
import { KIND_COPY, isDigital, normalizeInput, shortLink } from "@/lib/campaign-schema";
import { imageList } from "@/lib/uploads";
import { FREESTYLE_KEY, findTemplate } from "@/lib/video/templates";

const MAX_PROMPT_CHARS = 1200;

/** Video renders for a campaign, newest first. */
export async function GET(_req: Request, { params }: RouteContext<"/api/campaigns/[id]/videos">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  await reapStaleVideoJobs(c.id);
  const jobs = await db.aIJob.findMany({ where: { campaignId: c.id, jobType: "video" }, orderBy: { createdAt: "desc" }, take: 30 });
  return json({ videos: jobs.map(toVideo), secondsLeft: (await getUsage(ctx.org.id)).secondsLeft });
}

/** Start rendering a finished video from one script with one roster presenter. */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/videos">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);

  const body = await readJson<Partial<VideoInput> & { preview?: boolean }>(req);
  const scriptIndex = Number(body?.scriptIndex);
  const templateKey = typeof body?.templateKey === "string" && body.templateKey ? body.templateKey : undefined;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, MAX_PROMPT_CHARS) : "";
  const modelId = typeof body?.modelId === "string" ? body.modelId : "";
  const style = typeof body?.style === "string" ? body.style : "";
  if (!isModelStyle(style)) return err("Pick a style.");
  const voice = typeof body?.voice === "string" && body.voice ? body.voice : undefined;
  if (voice && !findPreset(voice)) return err("Pick a voice from the list.");
  if (voice && !getVoiceEngine()) return err("Voice presets aren't set up on this server.");

  const seconds = body?.seconds === undefined ? DEFAULT_VIDEO_SECONDS : Number(body.seconds);
  if (!Number.isInteger(seconds) || seconds < MIN_VIDEO_SECONDS || seconds > MAX_VIDEO_SECONDS) {
    return err(`Pick a length between ${formatSeconds(MIN_VIDEO_SECONDS)} and ${formatSeconds(MAX_VIDEO_SECONDS)}.`);
  }

  const campaignInput = normalizeInput(c.input);
  const images = imageList(campaignInput.product.images);
  const productImage = typeof body?.productImage === "string" && body.productImage ? body.productImage : undefined;
  if (productImage && !images.includes(productImage)) return err("That product image isn't on this campaign.");

  if (templateKey) {
    // Studio render: a video template plus the brand's prompt. No generated scripts needed.
    const template = findTemplate(templateKey);
    if (!template) return err("Pick a video template.");
    const { kind } = campaignInput.product;
    if (isDigital(kind) && template.physicalOnly) return err(`The ${template.name} template needs a physical product. Pick another one for your ${KIND_COPY[kind].noun}.`);
    if (templateKey === FREESTYLE_KEY && prompt.length < 10) return err("Describe the video you want in the prompt box.");
    if (!campaignInput.product.name.trim() || !campaignInput.product.description.trim()) return err(`Add the ${KIND_COPY[kind].noun} name and description first.`);
    if (isDigital(kind) && !shortLink(campaignInput.product.website)) return err(`Add the ${KIND_COPY[kind].link.toLowerCase()} first.`);
  } else {
    if (!Number.isInteger(scriptIndex) || scriptIndex < 0) return err("Pick a script or a video template.");
    const scripts = ((await currentSections(c.id)).scripts?.content as { scripts?: unknown[] } | undefined)?.scripts ?? [];
    if (!scripts[scriptIndex]) return err("That script doesn't exist. Generate the campaign's scripts first.");
  }

  // Core roster models, or a model uploaded by this organization.
  const model = await db.ugcModel.findFirst({
    where: { id: modelId, status: "active", OR: [{ isCore: true }, { ownerOrgId: ctx.org.id }] },
    include: { styles: true },
  });
  if (!model) return err("That presenter isn't available.");
  if (model.origin === "real_person" && !model.consentRef) return err("This presenter's likeness consent isn't on file yet, so it can't be used.");
  const st = model.styles.find((s) => s.style === style);
  if (st?.status !== "ready" || !st.previewUrl) return err(`${model.name} isn't ready in that style yet.`);

  await reapStaleVideoJobs(c.id);
  const running = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: "video", status: { in: ["queued", "running"] } } });
  if (running) return err("A video is already rendering for this campaign. Wait for it to finish.", 409);
  if (!rateLimit(`video:${ctx.org.id}`, 6, 60 * 60 * 1000).ok) return err("Too many video renders this hour. Try again shortly.", 429);
  const input: VideoInput = {
    ...(templateKey ? { templateKey, prompt } : { scriptIndex }),
    modelId: model.id,
    style,
    ...(voice ? { voice } : {}),
    ...(productImage ? { productImage } : {}),
    seconds,
  };
  const data = (extra: Partial<VideoInput>) => ({
    organizationId: ctx.org.id, campaignId: c.id, jobType: "video", inputData: { ...input, ...extra } as Prisma.InputJsonValue, outputData: {},
  });
  let job;
  // Previews are free. Without a video model configured every render is a preview.
  if (body?.preview !== true && finalsAvailable()) {
    // The offline writer only has a handful of stock lines, far too few for a long video.
    if (seconds > 60 && getProvider().id === "offline-template") return err("Videos over 60 seconds need an AI writer, which isn't set up on this server.", 501);
    const reserved = await reserveVideo(ctx.org.id, seconds, (tx, charge) => tx.aIJob.create({ data: data({ billing: "paid", charge }) }));
    if (!reserved.ok) return err(reserved.reason, 402);
    job = reserved.job;
  } else {
    job = await db.aIJob.create({ data: data({ billing: "preview" }) });
  }
  await startGeneration(job, ctx.user.id);
  await audit(ctx.org.id, ctx.user.id, "video.render_started", "campaign", c.id);
  after(() => runVideoRender(job.id));
  return json({ jobId: job.id });
}
