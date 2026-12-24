import { stageLabel } from "../job-stages";
import type { VideoInput, VideoOutput } from "./pipeline";
import { findTemplate } from "./templates";

/** The shape the Videos panel receives for each render. */
export function toVideo(j: { id: string; status: string; stage: string | null; progress: number; errorMessage: string | null; createdAt: Date; outputData: unknown; inputData?: unknown }) {
  const o = (j.outputData ?? {}) as VideoOutput;
  // Queued Studio renders have no output yet; show the template and prompt from the request.
  const i = (j.inputData ?? {}) as Partial<VideoInput>;
  const templateKey = o.templateKey ?? i.templateKey ?? null;
  return {
    id: j.id,
    status: j.status,
    stageLabel: stageLabel("video", j.stage),
    progress: j.progress,
    error: j.errorMessage,
    createdAt: j.createdAt.toISOString(),
    scriptTitle: o.scriptTitle ?? (templateKey ? findTemplate(templateKey)?.name ?? null : null),
    templateKey,
    prompt: o.prompt ?? i.prompt ?? null,
    modelName: o.modelName ?? null,
    style: o.style ?? null,
    provider: o.provider ?? null,
    speaks: o.speaks ?? null,
    preview: o.preview ?? (i.billing === "preview" ? true : null),
    productInFrame: o.productInFrame ?? null,
    productNote: o.productNote ?? null,
    voice: o.voice ?? null,
    voiceNote: o.voiceNote ?? null,
    seconds: o.seconds ?? null,
    /** Seconds charged to the plan or balance; null for previews and paid hires. */
    chargedSeconds: j.status === "succeeded" && i.charge ? i.charge.plan + i.charge.purchased : null,
    clipNote: o.clipNote ?? null,
    adapted: o.adapted ?? null,
    url: j.status === "succeeded" && o.file ? `/api/videos/${j.id}` : null,
  };
}

export type VideoView = ReturnType<typeof toVideo>;
