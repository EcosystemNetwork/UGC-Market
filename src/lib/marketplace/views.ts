import { db } from "@/lib/db";
import { jsonStrings, styleLabel } from "@/lib/models";
import { BRIEF_LABELS, feeFor, HIRE_LABELS } from "./fees";
import { reviewDeadline, sweepOverdueReviews, syncAiDeliveries } from "./service";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const appInclude = {
  creator: true,
  model: { include: { styles: { where: { status: "ready" } } } },
  submissions: { orderBy: { createdAt: "asc" as const } },
};

type AppRow = Awaited<ReturnType<typeof loadApps>>[number];
function loadApps(briefId: string) {
  return db.application.findMany({ where: { briefId }, include: appInclude, orderBy: { createdAt: "asc" } });
}

function applicationView(a: AppRow, jobs: Map<string, { status: string; progress: number; errorMessage: string | null }>) {
  const p = a.creator;
  const m = a.model;
  const job = a.videoJobId ? jobs.get(a.videoJobId) : undefined;
  return {
    id: a.id,
    kind: a.kind as "human" | "ai",
    name: p?.displayName ?? m?.name ?? "Unknown",
    handle: p?.handle ?? m?.slug ?? null,
    imageUrl: p?.avatarUrl ?? m?.styles.find((s) => s.style === a.style)?.previewUrl ?? null,
    style: a.style,
    styleLabel: a.style ? styleLabel(a.style) : null,
    pitch: a.pitch,
    status: a.status,
    hireStatus: a.hireStatus,
    hireLabel: a.hireStatus ? HIRE_LABELS[a.hireStatus] ?? a.hireStatus : null,
    amountCents: a.amountCents,
    feeCents: a.feeCents,
    revisions: a.revisions,
    releaseRequestedByAgent: a.releaseRequestedByAgent,
    disputeReason: a.disputeReason,
    disputeResolution: a.disputeResolution,
    disputeNote: a.disputeNote,
    // While a video waits for review: when it will be approved automatically.
    reviewBy: a.hireStatus === "submitted" && a.submissions.length ? reviewDeadline(a.submissions[a.submissions.length - 1].createdAt).toISOString() : null,
    rating: a.rating,
    creator: p
      ? {
          verified: Boolean(p.verifiedAt),
          rateCents: p.rateCents,
          payoutsEnabled: p.payoutsEnabled,
          rating: p.ratingCount ? Math.round((p.ratingSum / p.ratingCount) * 10) / 10 : null,
          ratingCount: p.ratingCount,
          niches: jsonStrings(p.niches),
          location: [p.location, p.country].filter(Boolean).join(", "),
        }
      : null,
    videoJob: job ? { status: job.status, progress: job.progress, error: job.errorMessage } : null,
    submissions: a.submissions.map((s) => ({ id: s.id, videoUrl: s.videoUrl, note: s.note, decision: s.decision, feedback: s.feedback, createdAt: s.createdAt.toISOString() })),
  };
}

export type ApplicationView = ReturnType<typeof applicationView>;

/** Everything the brand sees about a brief: listing fields, applicants and hires. */
export async function brandBriefView(briefId: string) {
  await syncAiDeliveries(briefId);
  await sweepOverdueReviews({ briefId });
  const b = await db.brief.findUniqueOrThrow({ where: { id: briefId } });
  const apps = await loadApps(b.id);
  const jobIds = apps.map((a) => a.videoJobId).filter((x): x is string => Boolean(x));
  const jobs = new Map(
    (await db.aIJob.findMany({ where: { id: { in: jobIds } }, select: { id: true, status: true, progress: true, errorMessage: true } })).map((j) => [j.id, j]),
  );
  const fee = feeFor(b.priceCents, b.feeBps);
  return {
    id: b.id,
    campaignId: b.campaignId,
    title: b.title,
    summary: b.summary,
    deliverables: jsonStrings(b.deliverables),
    platforms: jsonStrings(b.platforms),
    niches: jsonStrings(b.niches),
    priceCents: b.priceCents,
    feeCents: fee,
    feePercent: b.feeBps / 100,
    slots: b.slots,
    hired: apps.filter((a) => a.status === "accepted").length,
    openTo: b.openTo,
    status: b.status,
    statusLabel: BRIEF_LABELS[b.status] ?? b.status,
    createdVia: b.createdVia,
    applicationDeadline: iso(b.applicationDeadline),
    submissionDeadline: iso(b.submissionDeadline),
    publishedAt: iso(b.publishedAt),
    totalCents: (b.priceCents + fee) * b.slots,
    applications: apps.map((a) => applicationView(a, jobs)),
  };
}

export type BrandBriefView = Awaited<ReturnType<typeof brandBriefView>>;

/** What creators and the public see: the listing, never the applicants. */
export function publicBrief(b: {
  id: string;
  title: string;
  summary: string;
  deliverables: unknown;
  platforms: unknown;
  niches: unknown;
  priceCents: number;
  slots: number;
  openTo: string;
  status: string;
  applicationDeadline: Date | null;
  submissionDeadline: Date | null;
  publishedAt: Date | null;
  organization?: { name: string } | null;
  _count?: { applications: number };
}) {
  return {
    id: b.id,
    title: b.title,
    brand: b.organization?.name ?? null,
    summary: b.summary,
    deliverables: jsonStrings(b.deliverables),
    platforms: jsonStrings(b.platforms),
    niches: jsonStrings(b.niches),
    priceCents: b.priceCents,
    slots: b.slots,
    openTo: b.openTo,
    status: b.status,
    applicationDeadline: iso(b.applicationDeadline),
    submissionDeadline: iso(b.submissionDeadline),
    publishedAt: iso(b.publishedAt),
    applicants: b._count?.applications ?? null,
  };
}

export type PublicBrief = ReturnType<typeof publicBrief>;

export async function openBriefs(filter: { q?: string; platform?: string; niche?: string } = {}, take = 100) {
  const rows = await db.brief.findMany({
    where: { status: "open", openTo: { not: "ai" } },
    orderBy: { publishedAt: "desc" },
    take: 300,
    include: { organization: { select: { name: true } }, _count: { select: { applications: { where: { kind: "human" } } } } },
  });
  const q = filter.q?.trim().toLowerCase();
  return rows
    .map(publicBrief)
    .filter((b) => !q || [b.title, b.summary, ...b.niches].some((s) => s.toLowerCase().includes(q)))
    .filter((b) => !filter.platform || b.platforms.includes(filter.platform))
    .filter((b) => !filter.niche || b.niches.some((n) => n.toLowerCase().includes(filter.niche!.toLowerCase())))
    .slice(0, take);
}
