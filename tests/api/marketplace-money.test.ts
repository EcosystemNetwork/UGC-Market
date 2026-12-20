import crypto from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as signup from "@/app/api/auth/signup/route";
import * as campaignRoute from "@/app/api/campaigns/[id]/route";
import * as briefRoute from "@/app/api/campaigns/[id]/brief/route";
import * as appRoute from "@/app/api/applications/[id]/route";
import * as applyRoute from "@/app/api/briefs/[id]/apply/route";
import * as webhookRoute from "@/app/api/stripe/webhook/route";
import { retryMoneyMoves, submitVideo, syncAiDeliveries } from "@/lib/marketplace/service";
import { as, call, cookieJar, createCampaign, onboard, signUp, type TestUser } from "../harness";

/** Money edge cases against a stand-in for Stripe's REST API. */
const SECRET = "whsec_test";
let calls: string[] = [];
let failing = ""; // a path whose requests fail
let onRefund: (() => Promise<void>) | null = null;
const sent = (path: string) => calls.filter((c) => c.startsWith(`POST ${path}`)).length;
let checkoutBody = "";

let brand: TestUser;
let creatorId: string;
let creatorToken: string;
let seq = 0;

beforeAll(async () => {
  brand = await signUp("money");
  await onboard(brand);
  cookieJar.clear();
  const email = `money-creator-${Date.now()}@example.test`;
  await call(signup.POST, { body: { name: "Money Creator", email, password: "correct-horse-1", as: "creator" } });
  creatorToken = cookieJar.get("ugc_session")!;
  const p = await db.creatorProfile.findFirstOrThrow({ where: { user: { email } } });
  creatorId = p.id;
  await db.creatorProfile.update({ where: { id: p.id }, data: { stripeAccountId: "acct_1", payoutsEnabled: true } });
});

beforeEach(() => {
  calls = [];
  failing = "";
  onRefund = null;
  seq++;
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_stub");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("VIDEO_PROVIDER", "mock");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace("/v1", "");
    calls.push(`${init.method} ${path}`);
    const reply = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });
    if (failing && init.method === "POST" && path === failing) return reply({ error: { message: "Insufficient funds", code: "balance_insufficient" } }, 400);
    if (path === "/checkout/sessions") {
      checkoutBody = decodeURIComponent(String(init.body));
      return reply({ id: `cs_${seq}`, url: "https://checkout.stripe.test/x" });
    }
    if (path.startsWith("/checkout/sessions/") && init.method === "GET") return reply({ payment_status: "paid", payment_intent: { latest_charge: `ch_${seq}` } });
    if (path === "/refunds" && onRefund) await onRefund();
    if (path === "/transfers" && init.method === "GET") return reply({ data: [] });
    return reply({ id: `obj_${seq}` });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const act = (id: string, body: Record<string, unknown>) => {
  as(brand);
  return call(appRoute.POST, { params: { id }, body });
};
async function hire() {
  const campaignId = await createCampaign(brand);
  const saved = await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: 100, slots: 1, openTo: "human" } });
  await call(briefRoute.POST, { params: { id: campaignId }, body: { action: "publish" } });
  cookieJar.clear();
  cookieJar.set("ugc_session", creatorToken);
  const applied = await call(applyRoute.POST, { params: { id: saved.body.briefId }, body: { pitch: "Calm, honest skincare videos for TikTok." } });
  const id = applied.body.applicationId as string;
  await act(id, { action: "accept" });
  return { id, campaignId };
}
function paidWebhook(applicationId: string) {
  const payload = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: `cs_${seq}`, payment_status: "paid", metadata: { applicationId } } } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac("sha256", SECRET).update(`${t}.${payload}`).digest("hex");
  return webhookRoute.POST(new Request("http://test.local/webhook", { method: "POST", body: payload, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
}
async function paidHire() {
  const h = await hire();
  await act(h.id, { action: "fund" });
  expect((await paidWebhook(h.id)).status).toBe(200);
  return h;
}
const status = async (id: string) => (await db.application.findUniqueOrThrow({ where: { id } })).hireStatus;
const ledger = async (id: string) => (await db.ledgerEntry.findMany({ where: { applicationId: id } })).map((l) => `${l.kind}:${l.amountCents}`).sort();

describe("marketplace money edge cases", () => {
  it("won't delete a campaign with a live hire or payment records", async () => {
    const h = await paidHire();
    as(brand);
    const del = () => call(campaignRoute.DELETE, { method: "DELETE", params: { id: h.campaignId } });
    expect((await del()).status).toBe(409);
    await act(h.id, { action: "cancel" });
    as(brand);
    expect((await del()).status).toBe(409);
    expect(await ledger(h.id)).toEqual(["charge:11800", "refund:11800"]);
    const empty = await createCampaign(brand);
    expect((await call(campaignRoute.DELETE, { method: "DELETE", params: { id: empty } })).status).toBe(200);
  });

  it("returns from Checkout to a URL the server can read", async () => {
    const h = await hire();
    await act(h.id, { action: "fund" });
    const url = new URL(/success_url=([^&]+)/.exec(checkoutBody)![1]);
    expect(url.searchParams.get("paid")).toBe(h.id);
    expect(url.hash).toBe("#brief");
  });

  it("cancelling closes Checkout, and a payment that still lands is refunded once", async () => {
    const h = await hire();
    await act(h.id, { action: "fund" });
    expect((await act(h.id, { action: "cancel" })).status).toBe(200);
    expect(sent(`/checkout/sessions/cs_${seq}/expire`)).toBe(1);
    await paidWebhook(h.id);
    await paidWebhook(h.id);
    expect(sent("/refunds")).toBe(1);
    expect(await ledger(h.id)).toEqual(["charge:11800", "refund:11800"]);
  });

  it("a failed payout doesn't break approval and is retried", async () => {
    const h = await paidHire();
    await submitVideo(creatorId, h.id, "https://example.com/v", "");
    failing = "/transfers";
    expect((await act(h.id, { action: "approve" })).body.hireStatus).toBe("approved");
    expect(await ledger(h.id)).toEqual(["charge:11800"]);
    failing = "";
    expect((await retryMoneyMoves()).released).toBe(1);
    expect(await status(h.id)).toBe("released");
    expect(await ledger(h.id)).toEqual(["charge:11800", "platform_revenue:1800", "transfer:10000"]);
    expect((await retryMoneyMoves()).released).toBe(0);
  });

  it("a delivery can't slip in while a cancelled hire is being refunded", async () => {
    const h = await paidHire();
    let delivered: boolean | undefined;
    onRefund = async () => {
      delivered = (await submitVideo(creatorId, h.id, "https://example.com/v", "")).ok;
    };
    expect((await act(h.id, { action: "cancel" })).status).toBe(200);
    expect(delivered).toBe(false);
    expect(await status(h.id)).toBe("refunded");
    expect((await act(h.id, { action: "approve" })).status).toBe(409);
    expect(sent("/transfers")).toBe(0);
  });

  it("a failed refund is retried until it's recorded", async () => {
    const h = await paidHire();
    failing = "/refunds";
    expect((await act(h.id, { action: "cancel" })).status).toBe(200);
    expect(await ledger(h.id)).toEqual(["charge:11800"]);
    failing = "";
    expect((await retryMoneyMoves()).refunded).toBe(1);
    expect(await ledger(h.id)).toEqual(["charge:11800", "refund:11800"]);
  });

  it("never takes or keeps real money for an AI hire that can only render a preview", async () => {
    const campaignId = await createCampaign(brand);
    const saved = await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: 100, slots: 1, openTo: "ai" } });
    const model = await db.ugcModel.create({ data: { slug: `money-${Date.now()}`, name: "Preview Only", isCore: true, status: "active", bio: "", ageRange: "25-34", look: "", languages: [], niches: [], platforms: [], tone: [] } });
    const app = await db.application.create({ data: { briefId: saved.body.briefId, kind: "ai", modelId: model.id, style: "realistic", status: "accepted", hireStatus: "awaiting_funding", amountCents: 10000, feeCents: 1800 } });
    expect((await act(app.id, { action: "fund" })).status).toBe(501);
    expect(sent("/checkout/sessions")).toBe(0);
    // Paid earlier, then the video model was removed.
    const job = await db.aIJob.create({ data: { organizationId: brand.orgId, campaignId, jobType: "video", status: "succeeded", inputData: {}, outputData: { preview: true } } });
    await db.application.update({ where: { id: app.id }, data: { hireStatus: "funded", chargeRef: "ch_ai", videoJobId: job.id } });
    expect((await act(app.id, { action: "produce" })).status).toBe(501);
    await syncAiDeliveries(saved.body.briefId);
    expect(await status(app.id)).toBe("funded");
  });
});
