import "server-only";
import type { AIJob, Prisma } from "@prisma/client";
import { db } from "./db";
import { publishJob } from "./live";
import { formatSeconds, isPlanId, PLANS } from "./pricing";

export * from "./pricing";

/** How a video render is paid for, recorded on the job as inputData.billing. */
export type VideoBilling = "preview" | "paid" | "marketplace";
/** Seconds a paid render took from the plan's allowance and from the purchased balance (inputData.charge). */
export type VideoCharge = { plan: number; purchased: number };

type Db = Prisma.TransactionClient | typeof db;

function monthStart() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function getUsage(organizationId: string, client: Db = db) {
  const sub = await client.subscription.upsert({
    where: { organizationId },
    create: { organizationId },
    update: {},
  });
  const plan = isPlanId(sub.plan) ? sub.plan : "free";
  // Paying customers' months follow their Stripe billing date, so one payment buys one allowance.
  const since = sub.periodStart ?? monthStart();
  const [generations, actions, planSeconds] = await Promise.all([
    client.aIJob.count({ where: { organizationId, jobType: "generate", createdAt: { gte: since }, status: { not: "failed" } } }),
    client.aIJob.count({ where: { organizationId, jobType: { in: ["section", "rebuild"] }, createdAt: { gte: since }, status: { not: "failed" } } }),
    countPlanSeconds(organizationId, since, client),
  ]);
  const limits = PLANS[plan];
  const planSecondsLeft = Math.max(0, limits.secondsPerMonth - planSeconds);
  return {
    plan,
    limits,
    generations,
    actions,
    generationsLeft: Math.max(0, limits.generationsPerMonth - generations),
    actionsLeft: Math.max(0, limits.aiActionsPerMonth - actions),
    /** Finished seconds used from the plan's allowance this month. */
    planSeconds,
    planSecondsLeft,
    purchasedSeconds: sub.videoSeconds,
    /** Finished seconds the organization can still render: plan allowance + purchased. */
    secondsLeft: planSecondsLeft + sub.videoSeconds,
    /** Set when a Stripe subscription ends at the close of the paid month. */
    canceling: sub.status === "canceling",
  };
}

/** Campaign writing is included in every plan, up to a monthly fair-use cap. */
export async function checkGeneration(organizationId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const u = await getUsage(organizationId);
  if (u.generationsLeft > 0) return { ok: true };
  return { ok: false, reason: `You've reached the ${u.limits.generationsPerMonth} campaigns a month included in the ${u.limits.name} plan. Upgrade on the Billing page for more.` };
}

/** Plan seconds taken by this month's renders. Failed renders, previews and paid hires don't count. */
async function countPlanSeconds(organizationId: string, since: Date, client: Db) {
  const jobs = await client.aIJob.findMany({
    where: { organizationId, jobType: "video", createdAt: { gte: since }, status: { not: "failed" } },
    select: { inputData: true },
  });
  return jobs.reduce((sum, j) => sum + ((j.inputData as { charge?: VideoCharge } | null)?.charge?.plan ?? 0), 0);
}

/** Lock the organization's balance for the rest of the transaction, so two renders can't spend the same seconds. */
async function lockBalance(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "organizationId" = ${organizationId} FOR UPDATE`;
}

/**
 * Reserve the seconds a final render may use and create its job, together or not at all.
 * Plan seconds go first, then purchased ones. What the finished video doesn't use comes back in settleVideo.
 */
export async function reserveVideo(
  organizationId: string,
  seconds: number,
  createJob: (tx: Prisma.TransactionClient, charge: VideoCharge) => Promise<AIJob>,
): Promise<{ ok: true; job: AIJob } | { ok: false; reason: string }> {
  await db.subscription.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
  return db.$transaction(async (tx) => {
    await lockBalance(tx, organizationId);
    const u = await getUsage(organizationId, tx);
    if (u.secondsLeft < seconds) {
      return { ok: false as const, reason: `This video needs ${formatSeconds(seconds)} and you have ${formatSeconds(u.secondsLeft)} left. Add seconds on the Billing page, pick a shorter length, or render a free preview.` };
    }
    const plan = Math.min(seconds, u.planSecondsLeft);
    const charge = { plan, purchased: seconds - plan };
    if (charge.purchased) await tx.subscription.update({ where: { organizationId }, data: { videoSeconds: { decrement: charge.purchased } } });
    return { ok: true as const, job: await createJob(tx, charge) };
  });
}

/**
 * Finish a render exactly once and settle its seconds: a finished video pays only for the seconds delivered,
 * a failed one pays nothing. Returns false if the job had already ended (e.g. it was marked interrupted).
 */
export async function settleVideo(
  jobId: string,
  result: { status: "succeeded"; seconds: number; data: Prisma.AIJobUpdateManyMutationInput } | { status: "failed"; message: string },
): Promise<boolean> {
  const settled = await db.$transaction(async (tx) => {
    const job = await tx.aIJob.findUnique({ where: { id: jobId } });
    if (!job) return false;
    await lockBalance(tx, job.organizationId);
    const input = (job.inputData ?? {}) as Prisma.JsonObject & { charge?: VideoCharge };
    const held = input.charge;
    let charge: VideoCharge | undefined;
    if (held) {
      const used = result.status === "succeeded" ? Math.min(Math.ceil(result.seconds), held.plan + held.purchased) : 0;
      // Give purchased seconds back first: they never expire, plan seconds do.
      const plan = Math.min(used, held.plan);
      charge = { plan, purchased: used - plan };
    }
    const { count } = await tx.aIJob.updateMany({
      where: { id: jobId, status: { in: ["queued", "running"] } },
      data: {
        ...(result.status === "succeeded" ? result.data : { errorMessage: result.message.slice(0, 500) }),
        status: result.status,
        finishedAt: new Date(),
        ...(charge ? { inputData: { ...input, charge } as Prisma.InputJsonValue } : {}),
      },
    });
    if (!count) return false;
    const back = held && charge ? held.purchased - charge.purchased : 0;
    if (back) await tx.subscription.update({ where: { organizationId: job.organizationId }, data: { videoSeconds: { increment: back } } });
    return true;
  });
  if (settled) publishJob(jobId);
  return settled;
}
