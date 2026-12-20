import { getCreatorCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { err, respond } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { saveDelivery } from "@/lib/marketplace/deliveries";
import { submitVideo } from "@/lib/marketplace/service";

/**
 * Upload a hire's video. The raw file is the request body (not multipart), streamed to disk.
 * An optional note comes in the ?note= query parameter. On success the video is submitted for review.
 */
export async function POST(req: Request, { params }: RouteContext<"/api/creator/applications/[id]/upload">) {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Not signed in as a creator", 401);
  const { id } = await params;
  const app = await db.application.findFirst({ where: { id, creatorId: ctx.creator.id, status: "accepted" } });
  if (!app) return err("Hire not found", 404);
  if (app.hireStatus !== "funded" && app.hireStatus !== "revision_requested") {
    return err(app.hireStatus === "awaiting_funding" ? "Wait until the brand has paid into escrow before delivering." : "This hire isn't waiting for a video.", 409);
  }
  if (!rateLimit(`delivery:${ctx.creator.id}`, 20, 60 * 60 * 1000).ok) return err("Too many uploads this hour.", 429);
  const saved = await saveDelivery(app.id, req.body);
  if ("error" in saved) return err(saved.error, saved.status);
  return respond(await submitVideo(ctx.creator.id, app.id, saved.ref, new URL(req.url).searchParams.get("note") ?? ""));
}
