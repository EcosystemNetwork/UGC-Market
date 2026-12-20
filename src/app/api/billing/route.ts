import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { CREDIT_PACK, findVideoPack, isPlanId } from "@/lib/plans";
import { audit } from "@/lib/audit";

/**
 * Stripe is not connected yet. Outside production this endpoint lets you switch plans
 * and add credits so limits can be tested end to end. In production it refuses.
 */
export async function POST(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  if (ctx.permissions !== "owner" && ctx.permissions !== "admin") return err("Only owners and admins manage billing.", 403);
  if (process.env.NODE_ENV === "production") return err("Payments aren't connected yet. Contact support to change plans.", 501);
  const body = await readJson<{ plan?: string; addCredits?: boolean; videoPack?: string }>(req);
  if (body?.plan) {
    if (!isPlanId(body.plan)) return err("Unknown plan");
    await db.subscription.upsert({ where: { organizationId: ctx.org.id }, create: { organizationId: ctx.org.id, plan: body.plan }, update: { plan: body.plan } });
    await audit(ctx.org.id, ctx.user.id, `billing.plan.${body.plan}`, "subscription");
  }
  if (body?.addCredits) {
    await db.subscription.update({ where: { organizationId: ctx.org.id }, data: { credits: { increment: CREDIT_PACK.credits } } });
    await audit(ctx.org.id, ctx.user.id, "billing.credit_added", "subscription");
  }
  if (body?.videoPack) {
    const pack = findVideoPack(body.videoPack);
    if (!pack) return err("Unknown video credit pack");
    await db.subscription.upsert({
      where: { organizationId: ctx.org.id },
      create: { organizationId: ctx.org.id, videoCredits: pack.credits },
      update: { videoCredits: { increment: pack.credits } },
    });
    await audit(ctx.org.id, ctx.user.id, `billing.video_credits.${pack.key}`, "subscription");
  }
  return json({ ok: true });
}
