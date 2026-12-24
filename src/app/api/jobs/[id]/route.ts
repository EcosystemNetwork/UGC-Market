import { db } from "@/lib/db";
import { apiCtx, err, json } from "@/lib/http";
import { stageLabel } from "@/lib/job-stages";

export async function GET(_req: Request, { params }: RouteContext<"/api/jobs/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const job = await db.aIJob.findFirst({ where: { id, organizationId: ctx.org.id } });
  if (!job) return err("Job not found", 404);
  return json({
    id: job.id,
    status: job.status,
    stage: job.stage,
    stageLabel: stageLabel(job.jobType, job.stage),
    progress: job.progress,
    error: job.errorMessage,
    provider: job.provider,
    jobType: job.jobType,
  });
}
