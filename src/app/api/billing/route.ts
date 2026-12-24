import { audit } from "@/lib/audit";
import { changePlan, packCheckout } from "@/lib/billing";
import { db } from "@/lib/db";
import { apiCtx, baseUrl, err, json, readJson } from "@/lib/http";
import { paymentsMode, StripeError } from "@/lib/marketplace/stripe";
import { findPack, isPlanId } from "@/lib/plans";

/**
 * Change plan ({ plan }) or buy video seconds ({ pack }). With Stripe this returns a Checkout URL.
 * Without a Stripe key nothing is charged: development applies the change so limits can be tested,
 * and production refuses.
 */
export async function POST(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  if (ctx.permissions !== "owner" && ctx.permissions !== "admin") return err("Only owners and admins manage billing.", 403);
  const mode = paymentsMode();
  if (mode === "off") return err("Payments aren't connected yet. Contact support to change plans.", 501);
  const body = await readJson<{ plan?: string; pack?: string }>(req);
  const organizationId = ctx.org.id;

  try {
    if (body?.plan !== undefined) {
      if (typeof body.plan !== "string" || !isPlanId(body.plan)) return err("Unknown plan");
      if (mode === "stripe") {
        const r = await changePlan(organizationId, body.plan, baseUrl(req));
        if (!r.ok) return err(r.reason, r.status);
        await audit(organizationId, ctx.user.id, `billing.plan_requested.${body.plan}`, "subscription");
        return json(r);
      }
      await db.subscription.upsert({ where: { organizationId }, create: { organizationId, plan: body.plan }, update: { plan: body.plan } });
      await audit(organizationId, ctx.user.id, `billing.plan.${body.plan}`, "subscription");
      return json({ ok: true });
    }

    const pack = findPack(body?.pack);
    if (!pack) return err("Unknown pack of seconds");
    if (mode === "stripe") return json({ ok: true, checkoutUrl: await packCheckout(organizationId, pack, baseUrl(req)) });
    await db.subscription.upsert({ where: { organizationId }, create: { organizationId, videoSeconds: pack.seconds }, update: { videoSeconds: { increment: pack.seconds } } });
    await audit(organizationId, ctx.user.id, `billing.seconds.${pack.key}`, "subscription");
    return json({ ok: true });
  } catch (e) {
    if (e instanceof StripeError) return err(e.message, 402);
    throw e;
  }
}
