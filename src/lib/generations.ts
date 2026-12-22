import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { SECTION_META, type SectionKey } from "./campaign-schema";
import { currentSections } from "./sections";
import type { VideoOutput } from "./video/pipeline";

/**
 * The generations library: every campaign run, section rewrite and video render a
 * user asks for gets one Generation row. The row is created with its job and gets
 * the job's final result copied in when the job finishes.
 */

export const GENERATION_KINDS = ["campaign", "section", "video"] as const;
export type GenerationKind = (typeof GENERATION_KINDS)[number];
export const isGenerationKind = (k: unknown): k is GenerationKind => GENERATION_KINDS.includes(k as GenerationKind);

const OP_LABELS: Record<string, string> = {
  regenerate: "Regenerated",
  alternative: "Alternative",
  expand: "Expanded",
  simplify: "Simplified",
  tone: "Tone change",
  translate: "Translation",
};

function jobKind(jobType: string): GenerationKind {
  return jobType === "video" ? "video" : jobType === "section" ? "section" : "campaign";
}

function sectionTitle(input: { key?: string; op?: string; arg?: string }) {
  const section = SECTION_META[input.key as SectionKey]?.title ?? input.key ?? "Section";
  const op = OP_LABELS[input.op ?? ""] ?? input.op ?? "Rewrite";
  return `${section}: ${op}${input.arg ? ` (${input.arg})` : ""}`;
}

/** Record a new generation alongside the job that will produce it. Call right after creating the AIJob. */
export async function startGeneration(job: { id: string; organizationId: string; campaignId: string; jobType: string; inputData: unknown }, userId: string) {
  const campaign = await db.campaign.findUnique({ where: { id: job.campaignId }, select: { name: true } });
  const kind = jobKind(job.jobType);
  const input = (job.inputData ?? {}) as Record<string, unknown>;
  const title =
    job.jobType === "rebuild" ? `Rebuilt from the selected script: ${campaign?.name ?? "Untitled"}` : kind === "campaign" ? `Campaign: ${campaign?.name ?? "Untitled"}` : kind === "section" ? sectionTitle(input) : `Video: ${campaign?.name ?? "Untitled"}`;
  await db.generation.create({
    data: {
      userId,
      organizationId: job.organizationId,
      campaignId: job.campaignId,
      jobId: job.id,
      kind,
      title,
      input: input as Prisma.InputJsonValue,
      output: {},
    },
  });
}

/**
 * Copy a finished job's result into its generation row. Safe to call more than once and
 * never throws: the library must not break a render or a generation.
 */
export async function finishGeneration(jobId: string) {
  try {
    const job = await db.aIJob.findUnique({ where: { id: jobId }, include: { generation: true, campaign: { select: { name: true } } } });
    if (!job?.generation) return;
    const base = {
      status: job.status,
      provider: job.provider,
      errorMessage: job.errorMessage,
      finishedAt: job.finishedAt ?? (job.status === "succeeded" || job.status === "failed" ? new Date() : null),
    };

    if (job.jobType === "video") {
      const o = (job.outputData ?? {}) as VideoOutput;
      const done = job.status === "succeeded" && o.file;
      await db.generation.update({
        where: { id: job.generation.id },
        data: {
          ...base,
          title: o.scriptTitle ? `${o.scriptTitle}${o.modelName ? `, with ${o.modelName}` : ""}` : job.generation.title,
          output: o as Prisma.InputJsonValue,
          fileUrl: done ? `/api/videos/${job.id}` : null,
          mimeType: done ? "video/mp4" : null,
          bytes: o.bytes ?? null,
          seconds: o.seconds ?? null,
          costCents: o.estimatedCents ?? null,
        },
      });
      return;
    }

    if (job.jobType === "section") {
      const input = job.inputData as { key?: SectionKey; op?: string };
      // Snapshot the section the op produced, so the library keeps it even after later edits.
      const section = job.status === "succeeded" && input.key ? (await currentSections(job.campaignId))[input.key] : undefined;
      await db.generation.update({
        where: { id: job.generation.id },
        data: {
          ...base,
          output: (section ? { key: input.key, op: input.op, version: section.version, content: section.content } : {}) as Prisma.InputJsonValue,
        },
      });
      return;
    }

    // Full campaign generation or a rebuild: the job's output lists sections; snapshot their content too.
    const out = (job.outputData ?? {}) as { sections?: SectionKey[] };
    let sections: Record<string, unknown> = {};
    if (job.status === "succeeded" && out.sections?.length) {
      const cur = await currentSections(job.campaignId);
      sections = Object.fromEntries(out.sections.map((k) => [k, cur[k] ? { version: cur[k]!.version, content: cur[k]!.content } : null]));
    }
    await db.generation.update({
      where: { id: job.generation.id },
      data: { ...base, output: { ...(job.outputData as object), sections } as Prisma.InputJsonValue },
    });
  } catch (e) {
    console.error("[generations] sync", jobId, e);
  }
}

/** The shape the library page and API return for each generation. */
export function toGenerationView(g: {
  id: string;
  kind: string;
  title: string;
  status: string;
  campaignId: string | null;
  fileUrl: string | null;
  mimeType: string | null;
  seconds: number | null;
  bytes: number | null;
  provider: string | null;
  costCents: number | null;
  errorMessage: string | null;
  favorite: boolean;
  input: unknown;
  output: unknown;
  createdAt: Date;
  finishedAt: Date | null;
  campaign?: { name: string } | null;
  job?: { status: string; progress: number; errorMessage: string | null } | null;
}) {
  // A row still marked active follows its job, which a reaper may have failed since.
  const live = (g.status === "queued" || g.status === "running") && g.job ? g.job : null;
  const o = (g.output ?? {}) as VideoOutput & { content?: unknown; sections?: Record<string, unknown> };
  return {
    id: g.id,
    kind: g.kind as GenerationKind,
    title: g.title,
    status: live?.status ?? g.status,
    progress: live?.progress ?? (g.status === "succeeded" ? 100 : 0),
    error: live?.errorMessage ?? g.errorMessage,
    campaignId: g.campaignId,
    campaignName: g.campaign?.name ?? null,
    fileUrl: g.fileUrl,
    mimeType: g.mimeType,
    seconds: g.seconds,
    bytes: g.bytes,
    provider: g.provider,
    costCents: g.costCents,
    favorite: g.favorite,
    input: g.input,
    output: g.output,
    summary:
      g.kind === "video"
        ? [o.modelName, o.style, o.voice].filter(Boolean).join(" · ") || null
        : g.kind === "campaign" && o.sections
          ? `${Object.keys(o.sections).length} sections`
          : null,
    createdAt: g.createdAt.toISOString(),
    finishedAt: g.finishedAt?.toISOString() ?? null,
  };
}

export type GenerationView = ReturnType<typeof toGenerationView>;
