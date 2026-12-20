import { getCreatorCtx } from "@/lib/auth";
import { err, readJson, respond } from "@/lib/http";
import { openDispute, submitVideo, withdrawApplication } from "@/lib/marketplace/service";

/** Creator actions: withdraw | submit { videoUrl, note } | dispute { reason } */
export async function POST(req: Request, { params }: RouteContext<"/api/creator/applications/[id]">) {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Not signed in as a creator", 401);
  const { id } = await params;
  const body = (await readJson<{ action?: string; videoUrl?: unknown; note?: unknown; reason?: unknown }>(req)) ?? {};
  if (body.action === "withdraw") return respond(await withdrawApplication(ctx.creator.id, id));
  if (body.action === "submit") return respond(await submitVideo(ctx.creator.id, id, body.videoUrl, body.note));
  if (body.action === "dispute") return respond(await openDispute({ creatorId: ctx.creator.id }, id, body.reason));
  return err("Unknown action.");
}
