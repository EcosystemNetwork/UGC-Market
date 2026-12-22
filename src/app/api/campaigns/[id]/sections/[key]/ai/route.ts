import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { startGeneration } from "@/lib/generations";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { isSectionKey } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import { getUsage } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { reapStaleJobs, runSectionOp, SECTION_JOB_TYPES, SECTION_OPS, type SectionOp } from "@/lib/ai/pipeline";

export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/sections/[key]/ai">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  if (!isSectionKey(key)) return err("Unknown section", 404);
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ op?: string; arg?: string }>(req);
  const op = body?.op as SectionOp;
  if (!SECTION_OPS.includes(op)) return err("Unknown action");

  const cur = (await currentSections(c.id))[key];
  if (cur?.approved && (op === "regenerate" || op === "alternative"))
    return err("This section is approved. Unapprove it before replacing it.", 409);

  await reapStaleJobs(c.id);
  const busy = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: { in: SECTION_JOB_TYPES }, status: { in: ["queued", "running"] } } });
  if (busy) return err("Another AI job is running on this campaign. Wait for it to finish.", 409);
  if (!rateLimit(`ai:${ctx.user.id}`, 30, 10 * 60 * 1000).ok) return err("Slow down a little: too many AI actions in 10 minutes.", 429);
  const usage = await getUsage(ctx.org.id);
  if (usage.actionsLeft <= 0) return err(`You've used this month's ${usage.limits.aiActionsPerMonth} AI section actions. Upgrade on the Billing page.`, 402);

  const job = await db.aIJob.create({
    data: {
      organizationId: ctx.org.id,
      campaignId: c.id,
      jobType: "section",
      inputData: { key, op, arg: body?.arg?.slice(0, 60), seed: (cur?.version ?? 0) + 1 } as Prisma.InputJsonValue,
      outputData: {},
    },
  });
  await startGeneration(job, ctx.user.id);
  after(() => runSectionOp(job.id, ctx.user.id));
  return json({ jobId: job.id });
}
