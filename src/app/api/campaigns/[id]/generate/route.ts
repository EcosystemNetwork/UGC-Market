import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { startGeneration } from "@/lib/generations";
import { apiCtx, err, json } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { missingRequired, normalizeInput } from "@/lib/campaign-schema";
import { reserveGeneration } from "@/lib/plans";
import { rateLimit } from "@/lib/rate-limit";
import { reapStaleJobs, runGeneration, SECTION_JOB_TYPES } from "@/lib/ai/pipeline";
import { audit } from "@/lib/audit";

export async function POST(_req: Request, { params }: RouteContext<"/api/campaigns/[id]/generate">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);

  const missing = missingRequired(normalizeInput(c.input));
  if (missing.length) return err(`Before generating, fill in: ${missing.join(", ")}.`);

  // One generation at a time per campaign: stops double-clicks creating duplicate jobs.
  await reapStaleJobs(c.id);
  const running = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: { in: SECTION_JOB_TYPES }, status: { in: ["queued", "running"] } } });
  if (running) return json({ jobId: running.id, alreadyRunning: true });

  if (!rateLimit(`gen:${ctx.org.id}`, 10, 60 * 60 * 1000).ok) return err("Too many generations this hour. Try again shortly.", 429);
  const reserved = await reserveGeneration(ctx.org.id);
  if (!reserved.ok) return err(reserved.reason, 402);

  const job = await db.aIJob.create({
    data: {
      organizationId: ctx.org.id,
      campaignId: c.id,
      jobType: "generate",
      inputData: { usedCredit: reserved.usedCredit } as Prisma.InputJsonValue,
      outputData: {},
    },
  });
  await startGeneration(job, ctx.user.id);
  await audit(ctx.org.id, ctx.user.id, "campaign.generation_started", "campaign", c.id);
  after(() => runGeneration(job.id));
  return json({ jobId: job.id });
}
