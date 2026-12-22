import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { SCRIPT_DERIVED, SECTION_META } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import { startGeneration } from "@/lib/generations";
import { getUsage } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { reapStaleJobs, runRebuild, SECTION_JOB_TYPES } from "@/lib/ai/pipeline";

/** Rewrite script-derived sections around the selected script. Counts as one AI action. */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/rebuild">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ keys?: unknown }>(req);
  const asked = Array.isArray(body?.keys) ? body.keys : [];
  const keys = SCRIPT_DERIVED.filter((k) => asked.includes(k));
  if (!keys.length || asked.some((k) => !SCRIPT_DERIVED.includes(k)))
    return err(`Choose which to rebuild: ${SCRIPT_DERIVED.map((k) => SECTION_META[k].title).join(", ")}.`);

  const sections = await currentSections(c.id);
  if (!sections.scripts) return err("Generate the scripts first.", 404);
  const locked = keys.filter((k) => sections[k]?.approved);
  if (locked.length) return err(`Unapprove first: ${locked.map((k) => SECTION_META[k].title).join(", ")}.`, 409);

  await reapStaleJobs(c.id);
  const busy = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: { in: SECTION_JOB_TYPES }, status: { in: ["queued", "running"] } } });
  if (busy) return err("Another AI job is running on this campaign. Wait for it to finish.", 409);
  if (!rateLimit(`ai:${ctx.user.id}`, 30, 10 * 60 * 1000).ok) return err("Slow down a little: too many AI actions in 10 minutes.", 429);
  const usage = await getUsage(ctx.org.id);
  if (usage.actionsLeft <= 0) return err(`You've used this month's ${usage.limits.aiActionsPerMonth} AI section actions. Upgrade on the Billing page.`, 402);

  const job = await db.aIJob.create({
    data: { organizationId: ctx.org.id, campaignId: c.id, jobType: "rebuild", inputData: { keys } as Prisma.InputJsonValue, outputData: {} },
  });
  await startGeneration(job, ctx.user.id);
  after(() => runRebuild(job.id, ctx.user.id));
  return json({ jobId: job.id });
}
