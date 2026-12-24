import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { stillClip, toJpeg } from "./ffmpeg";
import { publicMediaBase, publishFrame } from "./public-frames";
import type { ClipSeconds } from "./compose";

export type ClipRequest = {
  /** Local 9:16 JPEG of the presenter, used as the first frame. */
  imagePath: string;
  prompt: string;
  seconds: ClipSeconds;
  outPath: string;
};

export type FrameRequest = {
  /** 9:16 JPEG of the presenter. */
  personaPath: string;
  /** The brand's product photo. */
  productPath: string;
  prompt: string;
  outPath: string;
};

export interface VideoProvider {
  id: string;
  label: string;
  /** Estimated price per generated second, in US cents. 0 for offline. */
  centsPerSecond: number;
  /** True when clips contain the presenter speaking (real model). False for the offline preview. */
  speaks: boolean;
  /** Returns the actual price in US cents when the provider reports it. */
  renderClip(req: ClipRequest): Promise<number | void>;
  /**
   * Optional: make a still of the presenter holding the real product, used as the first frame of
   * product shots so the video shows the brand's actual packaging. Throws on failure.
   */
  composeFrame?(req: FrameRequest): Promise<number | void>;
  /** Estimated price of one composed frame, in US cents. */
  frameCents?: number;
}

export class VideoProviderError extends Error {
  /** Trying again can't help (bad key, no credit), so the whole render should stop. */
  fatal = false;
}
function fatal(message: string) {
  const e = new VideoProviderError(message);
  e.fatal = true;
  return e;
}

// ---------------------------------------------------------------- Pollo

const POLLO_API = "https://pollo.ai/api/platform/v1/generation";
const POLLO_MODEL = process.env.POLLO_VIDEO_MODEL || "google/veo-3-1-fast";
const POLLO_RESOLUTION = process.env.POLLO_VIDEO_RESOLUTION || "720p";
const POLLO_FRAME_MODEL = process.env.POLLO_FRAME_MODEL || "google/nano-banana";
const POLL_MS = 4000;
const CLIP_TIMEOUT_MS = 12 * 60 * 1000;

type PolloTask = {
  costUsd?: number;
  generations?: { status: "waiting" | "processing" | "succeed" | "failed"; failMsg?: string | null; url?: string | null }[];
};

/** A failure that may clear by itself (network, 429, 5xx), so a status check can be repeated. */
class PolloTransientError extends VideoProviderError {}

/**
 * Pollo API (https://docs.pollo.ai). Submit a task, then poll it. Images must be public URLs,
 * so frames are published through this app while a task runs (see public-frames.ts).
 */
export class PolloProvider implements VideoProvider {
  id = `pollo:${POLLO_MODEL}`;
  label = `Pollo ${POLLO_MODEL}`;
  centsPerSecond = Number(process.env.POLLO_VIDEO_CENTS_PER_SECOND || 15);
  frameCents = Number(process.env.POLLO_FRAME_CENTS || 4);
  speaks = true;
  constructor(private key: string, private pollMs = POLL_MS) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    let body: string;
    try {
      res = await fetch(`${POLLO_API}/${path}`, { ...init, headers: { "x-api-key": this.key, "Content-Type": "application/json" }, signal: AbortSignal.timeout(60_000) });
      body = await res.text();
    } catch (e) {
      throw new PolloTransientError(`Couldn't reach Pollo: ${(e as Error).message}`);
    }
    if (res.ok) return JSON.parse(body) as T;
    let code = "";
    let message = body.slice(0, 300);
    try {
      const e = JSON.parse(body) as { errorCode?: string; message?: string };
      code = e.errorCode ?? "";
      message = e.message ?? message;
    } catch {}
    if (res.status === 401) throw fatal("Pollo rejected the API key. Check POLLO_API_KEY.");
    if (code === "CREDITS_INSUFFICIENT") throw fatal("The Pollo account is out of credits. Top up at api.pollo.ai/billing and retry.");
    if (code === "MODERATION_REJECTED" || code === "RATE_LIMIT_MODERATION") throw new VideoProviderError("Pollo's safety filter blocked this content. Edit the prompt and retry.");
    const text = `Pollo error ${res.status}${code ? ` ${code}` : ""}: ${message}`;
    throw res.status === 429 || res.status >= 500 ? new PolloTransientError(text) : new VideoProviderError(text);
  }

  /** Submit a task, wait for it, save the result and return what it cost in US cents. */
  private async run(endpoint: string, input: Record<string, unknown>, outPath: string, what: string): Promise<number | undefined> {
    // Not retried on failure: the task may have been accepted, and a second one would be charged too.
    const { taskId } = await this.call<{ taskId: string }>(endpoint, { method: "POST", body: JSON.stringify({ input }) });
    const deadline = Date.now() + CLIP_TIMEOUT_MS;
    for (;;) {
      await new Promise((r) => setTimeout(r, this.pollMs));
      if (Date.now() > deadline) throw new VideoProviderError(`The ${what} took longer than 12 minutes. Try again.`);
      let task: PolloTask;
      try {
        task = await this.call<PolloTask>(`${encodeURIComponent(taskId)}/status`);
      } catch (e) {
        if (e instanceof PolloTransientError) continue; // the clip is already paid for, so keep asking
        throw e;
      }
      const g = task.generations?.[0];
      if (g?.status === "failed") throw new VideoProviderError(`The ${what} model failed: ${g.failMsg || "no reason given"}`);
      if (g?.status !== "succeed") continue;
      await saveMedia(g.url ?? undefined, outPath, what); // Pollo deletes outputs after 14 days
      return typeof task.costUsd === "number" ? task.costUsd * 100 : undefined;
    }
  }

  async renderClip(req: ClipRequest) {
    const image = await publishFrame(req.imagePath);
    try {
      return await this.run(
        `${POLLO_MODEL}/video`,
        { prompt: req.prompt, image: image.url, aspectRatio: "9:16", duration: req.seconds, resolution: POLLO_RESOLUTION, generateAudio: true },
        req.outPath,
        "video clip",
      );
    } finally {
      await image.remove();
    }
  }

  async composeFrame(req: FrameRequest) {
    const productJpeg = `${req.outPath}.product.jpg`;
    await toJpeg(req.productPath, productJpeg); // uploads can be WebP or GIF; Pollo takes JPEG and PNG
    const images: Awaited<ReturnType<typeof publishFrame>>[] = [];
    try {
      for (const f of [req.personaPath, productJpeg]) images.push(await publishFrame(f));
      return await this.run(
        `${POLLO_FRAME_MODEL}/image`,
        { prompt: req.prompt, images: images.map((i) => i.url), aspectRatio: "9:16" },
        req.outPath,
        "product frame",
      );
    } finally {
      await Promise.all(images.map((i) => i.remove()));
    }
  }
}

// ---------------------------------------------------------------- Hedra

const HEDRA_API = "https://api.hedra.com/v3";
const HEDRA_MODEL = process.env.HEDRA_VIDEO_MODEL || "veo-31";
// "standard" costs 40 cents a second, more than a finished second sells for (lib/pricing.ts).
const HEDRA_QUALITY = process.env.HEDRA_VIDEO_QUALITY || "fast";
const HEDRA_RESOLUTION = process.env.HEDRA_VIDEO_RESOLUTION || "720p";
const HEDRA_FRAME_MODEL = process.env.HEDRA_FRAME_MODEL || "nano-banana";

type HedraError = { code?: string; message?: string };
type HedraJob = {
  status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
  outputs?: { status?: string; url?: string | null; error?: HedraError | null }[];
  error?: HedraError | null;
  cost?: number | null;
  currency?: string | null;
};

/** A failure that may clear by itself, so the same request can be sent again. */
class HedraTransientError extends VideoProviderError {}

/**
 * Hedra API v3 (https://www.hedra.com/docs). Upload the images, submit a job, then poll it. Frames are
 * uploaded directly, so unlike Pollo this also works from localhost.
 */
export class HedraProvider implements VideoProvider {
  id = `hedra:${HEDRA_MODEL}`;
  label = `Hedra ${HEDRA_MODEL}`;
  centsPerSecond = Number(process.env.HEDRA_VIDEO_CENTS_PER_SECOND || 14.29);
  frameCents = Number(process.env.HEDRA_FRAME_CENTS || 4);
  speaks = true;
  constructor(private key: string, private pollMs = POLL_MS) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    let body: string;
    try {
      res = await fetch(`${HEDRA_API}/${path}`, { ...init, headers: { Authorization: `Key ${this.key}`, ...init?.headers }, signal: AbortSignal.timeout(60_000) });
      body = await res.text();
    } catch (e) {
      throw new HedraTransientError(`Couldn't reach Hedra: ${(e as Error).message}`);
    }
    if (res.ok) return JSON.parse(body) as T;
    let error: HedraError = {};
    try {
      error = (JSON.parse(body) as { error?: HedraError }).error ?? {};
    } catch {}
    if (res.status === 401) throw fatal("Hedra rejected the API key. Check HEDRA_API_KEY.");
    if (res.status === 402) throw fatal("The Hedra API wallet is out of funds. Add funds at hedra.com/develop/billing and retry.");
    if (res.status === 403) throw fatal(`Hedra refused this key: ${error.message ?? "missing permission"}`);
    if (error.code === "MODERATION_FAILED") throw new VideoProviderError("Hedra's safety filter blocked this content. Edit the prompt and retry.");
    const text = `Hedra error ${res.status}: ${error.message ?? body.slice(0, 300)}`;
    throw res.status === 429 || res.status >= 500 ? new HedraTransientError(text) : new VideoProviderError(text);
  }

  /** Repeat a request while the failure looks temporary. */
  private async retry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        if (!(e instanceof HedraTransientError) || attempt === 4) throw e;
        await new Promise((r) => setTimeout(r, this.pollMs * attempt));
      }
    }
  }

  private async upload(file: string) {
    const form = new FormData();
    form.append("file", new Blob([await readFile(file)]), "frame.jpg");
    const { url } = await this.retry(() => this.call<{ url: string }>("files", { method: "POST", body: form }));
    return { source: "url", url };
  }

  /** Submit a job, wait for it, save the result and return what it cost in US cents. */
  private async run(model: string, input: Record<string, unknown>, outPath: string, what: string): Promise<number | undefined> {
    // The key makes a repeated submit return the first job instead of starting, and charging for, another.
    const body = JSON.stringify({ input, idempotency_key: randomUUID() });
    const { job_id } = await this.retry(() => this.call<{ job_id: string }>(`models/${model}`, { method: "POST", headers: { "Content-Type": "application/json" }, body }));
    const deadline = Date.now() + CLIP_TIMEOUT_MS;
    for (;;) {
      await new Promise((r) => setTimeout(r, this.pollMs));
      if (Date.now() > deadline) throw new VideoProviderError(`The ${what} took longer than 12 minutes. Try again.`);
      let job: HedraJob;
      try {
        job = await this.call<HedraJob>(`jobs/${encodeURIComponent(job_id)}`);
      } catch (e) {
        if (e instanceof HedraTransientError) continue; // the job is already running, so keep asking
        throw e;
      }
      if (job.status !== "COMPLETED" && job.status !== "FAILED") continue;
      const output = job.outputs?.[0];
      const error = job.error ?? output?.error;
      if (job.status === "FAILED" || error) throw new VideoProviderError(`The ${what} model failed: ${error?.message || "no reason given"}`);
      await saveMedia(output?.url ?? undefined, outPath, what); // output links expire
      return typeof job.cost === "number" && (job.currency ?? "USD") === "USD" ? job.cost * 100 : undefined;
    }
  }

  async renderClip(req: ClipRequest) {
    return this.run(
      HEDRA_MODEL,
      {
        prompt: req.prompt,
        start_image: await this.upload(req.imagePath),
        aspect_ratio: "9:16",
        duration_ms: req.seconds * 1000,
        resolution: HEDRA_RESOLUTION,
        quality: HEDRA_QUALITY,
        generate_audio: true,
      },
      req.outPath,
      "video clip",
    );
  }

  async composeFrame(req: FrameRequest) {
    const product = `${req.outPath}.product.jpg`;
    await toJpeg(req.productPath, product);
    const images = [await this.upload(req.personaPath), await this.upload(product)];
    return this.run(HEDRA_FRAME_MODEL, { prompt: req.prompt, images, aspect_ratio: "9:16", resolution: "1K" }, req.outPath, "product frame");
  }
}

/** Provider media URLs expire, so keep our own copy. */
async function saveMedia(url: string | undefined, outPath: string, what: string) {
  if (!url) throw new VideoProviderError(`The ${what} model returned nothing. It may have been blocked by the model's safety filter; edit the prompt and retry.`);
  for (let attempt = 1; ; attempt++) {
    try {
      const file = await fetch(url);
      if (!file.ok) throw new Error(String(file.status));
      await writeFile(outPath, Buffer.from(await file.arrayBuffer()));
      return;
    } catch (e) {
      if (attempt === 3) throw new VideoProviderError(`Couldn't download the generated ${what} (${(e as Error).message}).`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

// ---------------------------------------------------------------- fal.ai (only with VIDEO_PROVIDER=fal)

const FAL_MODEL = process.env.FAL_VIDEO_MODEL || "fal-ai/veo3.1/fast/image-to-video";
const FAL_RESOLUTION = process.env.FAL_VIDEO_RESOLUTION || "720p";
// Image edit model with several reference images (presenter + product). Nano Banana edit: $0.04/image.
const FAL_FRAME_MODEL = process.env.FAL_FRAME_MODEL || "fal-ai/nano-banana/edit";
type FalQueued = { request_id: string; status_url: string; response_url: string; cancel_url?: string };
type FalStatus = { status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED"; error?: string; error_type?: string };

/**
 * fal.ai queue API (https://fal.ai/docs/model-apis/model-endpoints/queue) with a Veo image-to-video
 * endpoint: 9:16, 4/6/8 s, native speech audio. Default: Veo 3.1 Fast ($0.15/s at the time of writing).
 */
class FalProvider implements VideoProvider {
  id = `fal:${FAL_MODEL}`;
  label = `fal.ai ${FAL_MODEL.replace(/^fal-ai\//, "")}`;
  centsPerSecond = Number(process.env.FAL_VIDEO_CENTS_PER_SECOND ?? 15);
  speaks = true;
  constructor(private key: string) {}

  private async call<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, { ...init, headers: { Authorization: `Key ${this.key}`, "Content-Type": "application/json", ...init?.headers } });
    const body = await res.text();
    if (res.status === 401 || res.status === 403) throw fatal("fal.ai rejected the API key. Check FAL_KEY.");
    if (res.status === 402) throw fatal("fal.ai account is out of credit. Top up at fal.ai and retry.");
    if (!res.ok) throw new VideoProviderError(`fal.ai error ${res.status}: ${body.slice(0, 300)}`);
    return JSON.parse(body) as T;
  }

  /** Submit to the fal queue, wait for the result and return its JSON. */
  private async run<T>(endpoint: string, input: Record<string, unknown>, what: string): Promise<T> {
    const q = await this.call<FalQueued>(`https://queue.fal.run/${endpoint}`, { method: "POST", body: JSON.stringify(input) });
    const deadline = Date.now() + CLIP_TIMEOUT_MS;
    for (;;) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const s = await this.call<FalStatus>(q.status_url);
      if (s.status === "COMPLETED") {
        if (s.error) throw new VideoProviderError(`The ${what} model failed: ${s.error}`);
        break;
      }
      if (Date.now() > deadline) {
        await fetch(q.cancel_url ?? q.status_url.replace(/\/status$/, "/cancel"), { method: "PUT", headers: { Authorization: `Key ${this.key}` } }).catch(() => {});
        throw new VideoProviderError(`The ${what} took longer than 12 minutes. Try again.`);
      }
    }
    return this.call<T>(q.response_url);
  }

  async renderClip(req: ClipRequest) {
    const out = await this.run<{ video?: { url?: string } }>(
      FAL_MODEL,
      {
        prompt: req.prompt,
        image_url: await dataUri(req.imagePath),
        aspect_ratio: "9:16",
        duration: `${req.seconds}s`,
        resolution: FAL_RESOLUTION,
        generate_audio: true,
      },
      "video clip",
    );
    await saveMedia(out.video?.url, req.outPath, "video clip");
  }

  frameCents = Number(process.env.FAL_FRAME_CENTS ?? 4);

  async composeFrame(req: FrameRequest) {
    const out = await this.run<{ images?: { url?: string }[] }>(
      FAL_FRAME_MODEL,
      {
        prompt: req.prompt,
        image_urls: [await dataUri(req.personaPath), await dataUri(req.productPath)],
        num_images: 1,
        aspect_ratio: "9:16",
        output_format: "jpeg",
      },
      "product frame",
    );
    await saveMedia(out.images?.[0]?.url, req.outPath, "product frame");
  }
}

async function dataUri(file: string) {
  const b = await readFile(file);
  const type = b[0] === 0x89 ? "image/png" : b.subarray(8, 12).toString("latin1") === "WEBP" ? "image/webp" : "image/jpeg";
  return `data:${type};base64,${b.toString("base64")}`;
}

// ---------------------------------------------------------------- offline

/** Builds a silent preview from the presenter image, so the whole flow works without an API key. */
class OfflineVideoProvider implements VideoProvider {
  id = "offline-preview";
  label = "Preview (still image and captions, no video model)";
  centsPerSecond = 0;
  speaks = false;
  async renderClip(req: ClipRequest) {
    await stillClip(req.imagePath, req.outPath, req.seconds);
  }
}

/** True when finals can be rendered (a real video model is configured), not only previews. */
export function finalsAvailable(): boolean {
  try {
    return getVideoProvider().speaks;
  } catch {
    return false;
  }
}

/** The free preview renderer: no video model, no cost. */
export function getPreviewProvider(): VideoProvider {
  return new OfflineVideoProvider();
}

export function getVideoProvider(): VideoProvider {
  const forced = process.env.VIDEO_PROVIDER;
  if (forced === "mock") return new OfflineVideoProvider();
  if (forced === "fal") {
    if (!process.env.FAL_KEY) throw new VideoProviderError("VIDEO_PROVIDER=fal but FAL_KEY is not set.");
    return new FalProvider(process.env.FAL_KEY);
  }
  const hedra = process.env.HEDRA_API_KEY;
  if (forced === "hedra" && !hedra) throw new VideoProviderError("VIDEO_PROVIDER=hedra but HEDRA_API_KEY is not set.");
  if (hedra && forced !== "pollo") return new HedraProvider(hedra);
  const key = process.env.POLLO_API_KEY;
  if (!key) {
    if (forced === "pollo") throw new VideoProviderError("VIDEO_PROVIDER=pollo but POLLO_API_KEY is not set.");
    return new OfflineVideoProvider();
  }
  // Checked before anything is charged: Pollo can't download frames from localhost.
  if (!publicMediaBase()) throw new VideoProviderError("Pollo needs a public https address for this app. Set PUBLIC_MEDIA_URL (or APP_URL).");
  return new PolloProvider(key);
}

export function videoProviderLabel(): string {
  try {
    return getVideoProvider().label;
  } catch (e) {
    return (e as Error).message;
  }
}
