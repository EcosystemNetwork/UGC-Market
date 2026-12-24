import { creditPack, syncSubscription } from "@/lib/billing";
import { db } from "@/lib/db";
import { err, json } from "@/lib/http";
import { verifyWebhook } from "@/lib/marketplace/stripe";
import { releasePendingFor, settleCheckout } from "@/lib/marketplace/service";

/**
 * Stripe events: checkout.session.completed and .async_payment_succeeded (escrow funded, video seconds bought, plan started),
 * customer.subscription.updated and .deleted (plan renewed, changed or ended) and account.updated (creator payouts enabled). Handlers are idempotent, so Stripe's retries are harmless.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return err("Webhook secret not configured", 501);
  const event = verifyWebhook(await req.text(), req.headers.get("stripe-signature"), secret);
  if (!event) return err("Invalid signature", 400);
  const o = event.data.object;

  if ((event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") && o.payment_status === "paid") {
    const metadata = (o.metadata ?? {}) as Record<string, string>;
    if (metadata.applicationId) await settleCheckout(metadata.applicationId, String(o.id));
    if (metadata.kind === "seconds") await creditPack({ id: String(o.id), amountCents: Number(o.amount_total ?? 0), metadata });
    if (metadata.kind === "plan" && o.subscription) await syncSubscription(String(o.subscription));
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") await syncSubscription(String(o.id));

  if (event.type === "account.updated") {
    const caps = o.capabilities as { transfers?: string } | undefined;
    if (o.payouts_enabled && caps?.transfers === "active") {
      const p = await db.creatorProfile.findFirst({ where: { stripeAccountId: String(o.id) } });
      if (p && !p.payoutsEnabled) {
        await db.creatorProfile.update({ where: { id: p.id }, data: { payoutsEnabled: true, verifiedAt: p.verifiedAt ?? new Date() } });
        await releasePendingFor(p.id);
      }
    }
  }
  return json({ received: true });
}
