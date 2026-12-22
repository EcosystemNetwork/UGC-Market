import { db } from "./db";

export type PlanId = "free" | "starter" | "growth" | "agency";

export const PLANS: Record<
  PlanId,
  { name: string; price: number; generationsPerMonth: number; aiActionsPerMonth: number; videosPerMonth: number; templates: number; features: string[] }
> = {
  free: {
    name: "Free",
    price: 0,
    generationsPerMonth: 2,
    aiActionsPerMonth: 20,
    videosPerMonth: 0,
    templates: 2,
    features: ["2 campaign generations / month", "Unlimited free video previews", "Paid briefs to human and AI creators", "Basic exports", "One workspace", "2 saved templates"],
  },
  starter: {
    name: "Starter",
    price: 19,
    generationsPerMonth: 15,
    aiActionsPerMonth: 200,
    videosPerMonth: 1,
    templates: 25,
    features: ["15 campaign generations / month", "1 finished AI video / month", "Complete creator briefs", "Scripts and concepts", "Campaign templates", "Basic asset storage"],
  },
  growth: {
    name: "Growth",
    price: 59,
    generationsPerMonth: 60,
    aiActionsPerMonth: 1000,
    videosPerMonth: 5,
    templates: 200,
    features: ["60 campaign generations / month", "5 finished AI videos / month", "Multiple active campaigns", "Collaboration", "Campaign analytics"],
  },
  agency: {
    name: "Agency",
    price: 149,
    generationsPerMonth: 250,
    aiActionsPerMonth: 5000,
    videosPerMonth: 12,
    templates: 1000,
    features: ["250 campaign generations / month", "12 finished AI videos / month", "Client workspaces", "Team access", "Shared templates", "Agency reporting"],
  },
};

export const CREDIT_PACK = { credits: 1, price: 19 };

/**
 * Finished videos are billed apart from campaign generations because they cost real money per render.
 * Estimated cost of one final (not yet checked against Pollo's credit price): Veo 3.1 Fast at $0.15/s × ~30–40 s (≤ 6 shots) + product frame
 * ($0.04) + voice ≈ $5.50, capped at 6 × 8 s = $7.20. Packs and plan allowances keep gross margin ≥ ~45%.
 * One-off credits cost more per video than Growth ($11.80) and Agency ($12.42), so subscribing is the better deal.
 * Previews (still image, captions, timing; no video model) are free and don't count.
 */
export const VIDEO_COST_CENTS = 550;
export const MAX_VIDEO_SHOTS = 6;
export const VIDEO_CREDIT_PACKS = [
  { key: "one", credits: 1, price: 15 },
  { key: "ten", credits: 10, price: 129 },
] as const;
export type VideoCreditPackKey = (typeof VIDEO_CREDIT_PACKS)[number]["key"];
export function findVideoPack(key: unknown) {
  return VIDEO_CREDIT_PACKS.find((p) => p.key === key);
}

/** How a video render is paid for, recorded on the job as inputData.billing. */
export type VideoBilling = "preview" | "plan" | "credit" | "marketplace";

export function isPlanId(p: string): p is PlanId {
  return p in PLANS;
}

function monthStart() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function getUsage(organizationId: string) {
  const sub = await db.subscription.upsert({
    where: { organizationId },
    create: { organizationId },
    update: {},
  });
  const plan = isPlanId(sub.plan) ? sub.plan : "free";
  const since = monthStart();
  const [generations, actions, videos] = await Promise.all([
    db.aIJob.count({ where: { organizationId, jobType: "generate", createdAt: { gte: since }, status: { not: "failed" } } }),
    db.aIJob.count({ where: { organizationId, jobType: { in: ["section", "rebuild"] }, createdAt: { gte: since }, status: { not: "failed" } } }),
    countPlanVideos(organizationId, since),
  ]);
  const limits = PLANS[plan];
  return {
    plan,
    credits: sub.credits,
    generations,
    actions,
    videos,
    limits,
    generationsLeft: Math.max(0, limits.generationsPerMonth - generations) + sub.credits,
    actionsLeft: Math.max(0, limits.aiActionsPerMonth - actions),
    videoCredits: sub.videoCredits,
    /** Final videos the plan still includes this month. */
    planVideosLeft: Math.max(0, limits.videosPerMonth - videos),
    /** Final videos the organization can still render: plan allowance + purchased credits. */
    videosLeft: Math.max(0, limits.videosPerMonth - videos) + sub.videoCredits,
  };
}

/** Reserve one full generation. Uses the monthly allowance first, then purchased credits. */
export async function reserveGeneration(organizationId: string): Promise<{ ok: true; usedCredit: boolean } | { ok: false; reason: string }> {
  const u = await getUsage(organizationId);
  if (u.generations < u.limits.generationsPerMonth) return { ok: true, usedCredit: false };
  if (u.credits > 0) {
    const res = await db.subscription.updateMany({ where: { organizationId, credits: { gt: 0 } }, data: { credits: { decrement: 1 } } });
    if (res.count === 1) return { ok: true, usedCredit: true };
  }
  return { ok: false, reason: `You've used all ${u.limits.generationsPerMonth} campaign generations on the ${u.limits.name} plan this month. Upgrade or buy a campaign credit on the Billing page.` };
}

/**
 * Final renders this month that used the plan's allowance. Previews, credit-paid renders and renders
 * bought through a marketplace hire don't count; failed ones don't either.
 */
async function countPlanVideos(organizationId: string, since: Date) {
  const [jobs, paid] = await Promise.all([
    db.aIJob.findMany({
      where: { organizationId, jobType: "video", createdAt: { gte: since }, status: { not: "failed" } },
      select: { id: true, inputData: true },
    }),
    db.application.findMany({ where: { videoJobId: { not: null }, brief: { organizationId } }, select: { videoJobId: true } }),
  ]);
  const hired = new Set(paid.map((p) => p.videoJobId));
  return jobs.filter((j) => {
    if (hired.has(j.id)) return false;
    const billing = (j.inputData as { billing?: VideoBilling } | null)?.billing;
    // Renders from before billing was recorded count against the plan.
    return billing === undefined || billing === "plan";
  }).length;
}

/** Reserve one final video: the plan's monthly allowance first, then a purchased video credit. */
export async function reserveVideo(organizationId: string): Promise<{ ok: true; billing: "plan" | "credit" } | { ok: false; reason: string }> {
  const u = await getUsage(organizationId);
  if (u.planVideosLeft > 0) return { ok: true, billing: "plan" };
  const res = await db.subscription.updateMany({ where: { organizationId, videoCredits: { gt: 0 } }, data: { videoCredits: { decrement: 1 } } });
  if (res.count === 1) return { ok: true, billing: "credit" };
  const included = u.limits.videosPerMonth
    ? `You've used the ${u.limits.videosPerMonth} finished video${u.limits.videosPerMonth === 1 ? "" : "s"} included with ${u.limits.name} this month`
    : `The ${u.limits.name} plan doesn't include finished videos`;
  return { ok: false, reason: `${included}. Buy video credits on the Billing page, or render a free preview.` };
}

/** Give back the credit a failed final render used. */
export async function refundVideoCredit(organizationId: string) {
  await db.subscription.update({ where: { organizationId }, data: { videoCredits: { increment: 1 } } });
}
