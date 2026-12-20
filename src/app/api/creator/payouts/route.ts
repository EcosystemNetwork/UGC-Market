import { getCreatorCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { baseUrl, err, json } from "@/lib/http";
import * as stripe from "@/lib/marketplace/stripe";
import { releasePendingFor } from "@/lib/marketplace/service";

/**
 * Connect payouts. With Stripe: create the creator's Express account once and return a hosted
 * onboarding link. In dev without Stripe: mark payouts enabled so the release flow can be tried.
 */
export async function POST(req: Request) {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Not signed in as a creator", 401);
  const mode = stripe.paymentsMode();
  if (mode === "off") return err("Payouts aren't connected yet.", 501);
  if (mode === "simulated") {
    await db.creatorProfile.update({ where: { id: ctx.creator.id }, data: { payoutsEnabled: true, verifiedAt: new Date() } });
    await releasePendingFor(ctx.creator.id);
    return json({ ok: true, simulated: true });
  }
  const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: ctx.creator.id } });
  let accountId = p.stripeAccountId;
  if (!accountId) {
    accountId = (await stripe.createPayoutAccount(ctx.user.email)).id;
    await db.creatorProfile.update({ where: { id: p.id }, data: { stripeAccountId: accountId } });
  }
  const back = `${baseUrl(req)}/creator?payouts=1`;
  const link = await stripe.payoutOnboardingLink(accountId, back, back);
  return json({ ok: true, url: link.url });
}

/** Re-check the Stripe account after onboarding returns; enables payouts and releases waiting hires. */
export async function GET() {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Not signed in as a creator", 401);
  const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: ctx.creator.id } });
  if (p.stripeAccountId && stripe.paymentsMode() === "stripe" && !p.payoutsEnabled && (await stripe.payoutAccountReady(p.stripeAccountId))) {
    await db.creatorProfile.update({ where: { id: p.id }, data: { payoutsEnabled: true, verifiedAt: p.verifiedAt ?? new Date() } });
    await releasePendingFor(p.id);
  }
  return json({ payoutsEnabled: (await db.creatorProfile.findUniqueOrThrow({ where: { id: p.id } })).payoutsEnabled });
}
