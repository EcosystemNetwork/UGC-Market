import { apiCtx, baseUrl, err, readJson, respond } from "@/lib/http";
import {
  cancelHire,
  decideApplication,
  fundHire,
  openDispute,
  produceAiVideo,
  rateHire,
  reviewSubmission,
  type Actor,
} from "@/lib/marketplace/service";

type Body = { action?: string; feedback?: unknown; rating?: unknown; reason?: unknown; scriptIndex?: unknown };

/**
 * Brand actions on an applicant or hire:
 * accept | reject | fund | produce (AI hires) | approve | revision | cancel | dispute | rate
 */
export async function POST(req: Request, { params }: RouteContext<"/api/applications/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson<Body>(req)) ?? {};
  const actor: Actor = { orgId: ctx.org.id, userId: ctx.user.id, via: "app" };
  const moneyRole = ctx.permissions === "owner" || ctx.permissions === "admin";

  switch (body.action) {
    case "accept":
    case "reject":
      return respond(await decideApplication(actor, id, body.action));
    case "fund":
      if (!moneyRole) return err("Only owners and admins can pay for hires.", 403);
      return respond(await fundHire(actor, id, baseUrl(req)));
    case "produce":
      return respond(await produceAiVideo(actor, id, body.scriptIndex));
    case "approve":
      if (!moneyRole) return err("Only owners and admins can approve and release payment.", 403);
      return respond(await reviewSubmission(actor, id, "approve", body.feedback));
    case "revision":
      return respond(await reviewSubmission(actor, id, "revision", body.feedback));
    case "cancel":
      if (!moneyRole) return err("Only owners and admins can cancel paid hires.", 403);
      return respond(await cancelHire(actor, id));
    case "dispute":
      return respond(await openDispute({ orgId: ctx.org.id, userId: ctx.user.id }, id, body.reason));
    case "rate":
      return respond(await rateHire(actor, id, body.rating));
    default:
      return err("Unknown action.");
  }
}
