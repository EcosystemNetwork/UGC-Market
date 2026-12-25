import "server-only";
import crypto from "node:crypto";

/**
 * Minimal Stripe client over the REST API (no SDK dependency).
 * Escrow uses Connect "separate charges and transfers": the brand pays the platform through Checkout,
 * the platform holds the funds, and on approval transfers the creator's price to their Express account,
 * using the original charge as source_transaction.
 *
 * Without STRIPE_SECRET_KEY, payments are simulated outside production so the whole flow can be tested.
 */

export type PaymentsMode = "stripe" | "simulated" | "off";

export function paymentsMode(): PaymentsMode {
  if (process.env.STRIPE_SECRET_KEY) return "stripe";
  return process.env.NODE_ENV === "production" ? "off" : "simulated";
}

type Scalar = string | number | boolean;
type Params = { [k: string]: Scalar | undefined | null | Params | (Scalar | Params)[] };

/** Stripe's form encoding: nested objects become a[b][c]=v. */
function encode(params: Params, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v))
      v.forEach((item, i) =>
        typeof item === "object" ? out.push(...encode(item, `${key}[${i}]`)) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`),
      );
    else if (typeof v === "object") out.push(...encode(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

/** A failed Stripe request. `code` is Stripe's error code, e.g. "charge_already_refunded". */
export class StripeError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/**
 * Stripe replays a key's first result, failures included, for a day. Keys for money we retry change
 * every hour: double clicks still collapse into one request, and a later retry is a fresh attempt.
 */
const hourly = (key: string) => `${key}-${Math.floor(Date.now() / 3_600_000)}`;

export async function stripe<T>(method: "GET" | "POST", path: string, params: Params = {}, idempotencyKey?: string): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured");
  const body = encode(params).join("&");
  const url = `https://api.stripe.com/v1${path}${method === "GET" && body ? `?${body}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "POST" ? body : undefined,
  });
  const data = (await res.json()) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) throw new StripeError(`Stripe: ${data.error?.message ?? res.status}`, data.error?.code);
  return data;
}

/** Checkout for one hire: the creator's price plus the platform fee, if any, as separate line items. */
export async function createHireCheckout(opts: {
  applicationId: string;
  briefTitle: string;
  creatorName: string;
  amountCents: number;
  feeCents: number;
  successUrl: string;
  cancelUrl: string;
}) {
  const s = await stripe<{ id: string; url: string }>(
    "POST",
    "/checkout/sessions",
    {
      mode: "payment",
      success_url: opts.successUrl,
      cancel_url: opts.cancelUrl,
      client_reference_id: opts.applicationId,
      metadata: { applicationId: opts.applicationId },
      payment_intent_data: { transfer_group: opts.applicationId, metadata: { applicationId: opts.applicationId } },
      line_items: [
        { quantity: 1, price_data: { currency: "usd", unit_amount: opts.amountCents, product_data: { name: `${opts.briefTitle}: video by ${opts.creatorName}` } } },
        ...(opts.feeCents ? [{ quantity: 1, price_data: { currency: "usd", unit_amount: opts.feeCents, product_data: { name: "UGC Market service fee" } } }] : []),
      ],
    },
    `checkout-${opts.applicationId}`,
  );
  return s;
}

/** Close an open Checkout page so it can no longer be paid. Fails if it was already paid or has expired. */
export async function expireCheckout(sessionId: string) {
  await stripe("POST", `/checkout/sessions/${sessionId}/expire`);
}

/** The charge behind a completed Checkout session, used as the transfer's source. */
export async function chargeForCheckout(sessionId: string): Promise<{ paid: boolean; chargeId: string | null }> {
  const s = await stripe<{ payment_status: string; payment_intent: { latest_charge: string | null } | null }>(
    "GET",
    `/checkout/sessions/${sessionId}`,
    { expand: ["payment_intent"] },
  );
  return { paid: s.payment_status === "paid", chargeId: s.payment_intent?.latest_charge ?? null };
}

/**
 * Pay a creator from the hire's charge. Safe to retry: a transfer already made for this hire is returned
 * instead of making another.
 */
export async function transferToCreator(opts: { applicationId: string; amountCents: number; destination: string; chargeId: string }) {
  const made = await stripe<{ data?: { id: string }[] }>("GET", "/transfers", { transfer_group: opts.applicationId, limit: 1 });
  if (made.data?.[0]) return { id: made.data[0].id };
  return stripe<{ id: string }>(
    "POST",
    "/transfers",
    { amount: opts.amountCents, currency: "usd", destination: opts.destination, source_transaction: opts.chargeId, transfer_group: opts.applicationId },
    hourly(`transfer-${opts.applicationId}`),
  );
}

/** Refund a charge in full. Safe to retry: a charge that was already refunded counts as done. */
export async function refundCharge(chargeId: string): Promise<void> {
  try {
    await stripe("POST", "/refunds", { charge: chargeId }, hourly(`refund-${chargeId}`));
  } catch (e) {
    if (!(e instanceof StripeError && e.code === "charge_already_refunded")) throw e;
  }
}

/** Create the creator's Express account (once) and a link to Stripe-hosted onboarding. */
export async function createPayoutAccount(email: string) {
  return stripe<{ id: string }>("POST", "/accounts", {
    type: "express",
    email,
    capabilities: { transfers: { requested: true } },
    business_type: "individual",
  });
}

export async function payoutOnboardingLink(accountId: string, returnUrl: string, refreshUrl: string) {
  return stripe<{ url: string }>("POST", "/account_links", { account: accountId, type: "account_onboarding", return_url: returnUrl, refresh_url: refreshUrl });
}

export async function payoutAccountReady(accountId: string): Promise<boolean> {
  const a = await stripe<{ payouts_enabled: boolean; capabilities?: { transfers?: string } }>("GET", `/accounts/${accountId}`);
  return a.payouts_enabled && a.capabilities?.transfers === "active";
}

/** Verify a Stripe-Signature header (v1 scheme, 5-minute tolerance). Returns the parsed event or null. */
export function verifyWebhook(payload: string, header: string | null, secret: string, now = Date.now()): { type: string; data: { object: Record<string, unknown> } } | null {
  if (!header) return null;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || sigs.length === 0 || Math.abs(now / 1000 - t) > 300) return null;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const ok = sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
  if (!ok) return null;
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}
