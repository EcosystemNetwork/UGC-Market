import { db } from "@/lib/db";
import { err, json } from "@/lib/http";
import { verifyWebhook } from "@/lib/marketplace/stripe";
import * as stripe from "@/lib/marketplace/stripe";
import { markFunded, releasePendingFor } from "@/lib/marketplace/service";

/**
 * Stripe events: checkout.session.completed (escrow funded) and account.updated (creator payouts
 * enabled). Handlers are idempotent, so Stripe's retries are harmless.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return err("Webhook secret not configured", 501);
  const event = verifyWebhook(await req.text(), req.headers.get("stripe-signature"), secret);
  if (!event) return err("Invalid signature", 400);
  const o = event.data.object;

  if (event.type === "checkout.session.completed" && o.payment_status === "paid") {
    const applicationId = (o.metadata as Record<string, string> | undefined)?.applicationId;
    if (applicationId && (await db.application.findUnique({ where: { id: applicationId } }))) {
      const { chargeId } = await stripe.chargeForCheckout(String(o.id));
      await markFunded(applicationId, chargeId, false);
    }
  }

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
