import { getAdminCtx, getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { err } from "@/lib/http";
import { serveStored } from "@/lib/storage";
import { videoFile, type VideoOutput } from "@/lib/video/pipeline";

/** Platform admins may watch a render only when it was delivered for a hire that went to dispute. */
async function adminMayView(jobId: string) {
  if (!(await getAdminCtx())) return false;
  return Boolean(await db.submission.findFirst({ where: { videoUrl: `/api/videos/${jobId}`, application: { disputeReason: { not: null } } }, select: { id: true } }));
}

/** Stream a finished video to members of its organization. Supports Range for seeking. */
export async function GET(req: Request, { params }: RouteContext<"/api/videos/[id]">) {
  const { id } = await params;
  const ctx = await getCtx();
  const job = await db.aIJob.findFirst({ where: { id, jobType: "video", status: "succeeded" } });
  const allowed = job && (job.organizationId === ctx?.org.id || (await adminMayView(id)));
  if (!allowed) return ctx || (await getAdminCtx()) ? err("Video not found", 404) : err("Not signed in", 401);
  const out = job.outputData as VideoOutput;
  const file = out.file ? videoFile(out.file) : null;
  if (!file) return err("Video not found", 404);

  const name = `${(out.scriptTitle || "ugc-video").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "ugc-video"}.mp4`;
  return serveStored(req, file, {
    "Content-Type": "video/mp4",
    "Cache-Control": "private, max-age=3600",
    "Content-Disposition": `${new URL(req.url).searchParams.has("download") ? "attachment" : "inline"}; filename="${name}"`,
  });
}
