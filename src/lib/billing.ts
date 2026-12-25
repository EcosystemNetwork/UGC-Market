import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { stripe } from "./marketplace/stripe";
import { carryPlanSeconds, findPack, formatSeconds, isPlanId, PLANS, type PlanId, type SecondPack } from "./plans";

/**
 * Plans (Stripe subscriptions) and one-off packs of video seconds, both sold through Stripe Checkout.
 * Nothing is granted when a button is pressed: seconds and plans arrive with Stripe's signed webhook.
 * Prices come from lib/pricing.ts, so there is nothing to set up in the Stripe dashboard except the webhook.
 */

type StripeSubscription = {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  current_period_start?: number; // older API versions; newer ones keep it on the item
  metadata: Record<string, string>;
  items: { data: { id: string; current_period_start?: number }[] };
};

/** When the paid month began. */
function periodStart(s: StripeSubscription): Date | null {
  const start = s.current_period_start ?? s.items.data[0]?.current_period_start;
  return start ? new Date(start * 1000) : null;
}

/** Double clicks reuse one request. Stripe also replays failures, so a new minute counts as a new attempt (e.g. with another card). */
const clickKey = (...parts: string[]) => [...parts, Math.floor(Date.now() / 60_000)].join("-");

/** Checkout for a pack of seconds. */
export async function packCheckout(organizationId: string, pack: SecondPack, base: string): Promise<string> {
  const s = await stripe<{ url: string }>("POST", "/checkout/sessions", {
    mode: "payment",
    success_url: `${base}/billing?paid=1`,
    cancel_url: `${base}/billing`,
    client_reference_id: organizationId,
    metadata: { kind: "seconds", organizationId, pack: pack.key },
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: pack.price * 100, product_data: { name: `UGC Market: ${formatSeconds(pack.seconds)} of finished video` } } }],
  });
  return s.url;
}

/** Add seconds to the balance once per `ref`, however often the event behind it is repeated. */
async function addSeconds(organizationId: string, ref: string, seconds: number, amountCents: number) {
  try {
    await db.$transaction([
      db.secondsPurchase.create({ data: { organizationId, stripeSessionId: ref, seconds, amountCents } }),
      db.subscription.upsert({ where: { organizationId }, create: { organizationId, videoSeconds: seconds }, update: { videoSeconds: { increment: seconds } } }),
    ]);
  } catch (e) {
    const known = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && (await db.secondsPurchase.findUnique({ where: { stripeSessionId: ref } }));
    if (!known) throw e; // not added yet: let Stripe send the event again
  }
}

/** A pack was paid for. */
export async function creditPack(session: { id: string; amountCents: number; metadata: Record<string, string> }) {
  const pack = findPack(session.metadata.pack);
  const { organizationId } = session.metadata;
  if (!pack || !organizationId) throw new Error(`Paid Checkout session ${session.id} has no known pack`);
  await addSeconds(organizationId, session.id, pack.seconds, session.amountCents);
}

const recurring = (plan: PlanId) => ({ currency: "usd", unit_amount: PLANS[plan].price * 100, recurring: { interval: "month" } });

export type PlanChange = { ok: true; checkoutUrl?: string; message?: string } | { ok: false; reason: string; status: number };

/**
 * Move to another plan.
 * - No subscription yet: Checkout.
 * - Upgrade: a new paid month starts today at the new price, and unused plan seconds move to the purchased balance.
 * - Downgrade: the current plan ends after the month already paid for; the customer then picks the smaller one.
 */
export async function changePlan(organizationId: string, plan: PlanId, base: string): Promise<PlanChange> {
  const sub = await db.subscription.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
  const current = isPlanId(sub.plan) ? sub.plan : "free";
  const id = sub.providerSubscriptionId;

  if (!id) {
    if (plan === "free") {
      await db.subscription.update({ where: { organizationId }, data: { plan: "free" } });
      return { ok: true };
    }
    const metadata = { organizationId, plan };
    const s = await stripe<{ url: string }>(
      "POST",
      "/checkout/sessions",
      {
        mode: "subscription",
        success_url: `${base}/billing?paid=1`,
        cancel_url: `${base}/billing`,
        client_reference_id: organizationId,
        metadata: { kind: "plan", ...metadata },
        subscription_data: { metadata },
        line_items: [{ quantity: 1, price_data: { ...recurring(plan), product_data: { name: `UGC Market ${PLANS[plan].name}` } } }],
      },
      clickKey("plan", organizationId, plan),
    );
    return { ok: true, checkoutUrl: s.url };
  }

  if (PLANS[plan].price < PLANS[current].price) {
    await stripe("POST", `/subscriptions/${id}`, { cancel_at_period_end: true });
    await syncSubscription(id);
    return { ok: true, message: `${PLANS[current].name} stays active until the end of the month you've paid for.${plan === "free" ? "" : ` Choose ${PLANS[plan].name} after that.`}` };
  }
  if (plan === current) {
    if (sub.status !== "canceling") return { ok: false, reason: `You're already on ${PLANS[plan].name}.`, status: 409 };
    await stripe("POST", `/subscriptions/${id}`, { cancel_at_period_end: false });
    await syncSubscription(id);
    return { ok: true, message: `${PLANS[plan].name} will keep renewing.` };
  }

  const live = await stripe<StripeSubscription>("GET", `/subscriptions/${id}`);
  const product = await stripe<{ id: string }>("POST", "/products", { name: `UGC Market ${PLANS[plan].name}` }, clickKey("product", organizationId, plan));
  // Fails, changing nothing, if the card is declined.
  const upgraded = await stripe<StripeSubscription>("POST", `/subscriptions/${id}`, {
    items: [{ id: live.items.data[0].id, price_data: { ...recurring(plan), product: product.id } }],
    billing_cycle_anchor: "now",
    proration_behavior: "none",
    payment_behavior: "error_if_incomplete",
    cancel_at_period_end: false,
    metadata: { organizationId, plan },
  }, clickKey("upgrade", id, plan));
  await carryPlanSeconds(organizationId, `${id}-${plan}-${sub.periodStart?.getTime() ?? 0}`, { plan: current, periodStart: sub.periodStart }, periodStart(upgraded) ?? new Date());
  await syncSubscription(id);
  return { ok: true, message: `You're on ${PLANS[plan].name}.` };
}

const LIVE = new Set(["active", "trialing", "past_due"]);

/** Copy a subscription's current state from Stripe. Reading it fresh makes late or repeated events harmless. */
export async function syncSubscription(id: string) {
  const s = await stripe<StripeSubscription>("GET", `/subscriptions/${id}`);
  const { organizationId, plan } = s.metadata ?? {};
  if (!organizationId || !plan || !isPlanId(plan)) return; // not one of ours
  if (!LIVE.has(s.status)) {
    await db.subscription.updateMany({ where: { organizationId, providerSubscriptionId: id }, data: { plan: "free", providerSubscriptionId: null, periodStart: null, status: "active" } });
    return;
  }
  const data = { plan, providerSubscriptionId: id, status: s.cancel_at_period_end ? "canceling" : s.status, periodStart: periodStart(s) };
  await db.subscription.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
}
