import { beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import * as signup from "@/app/api/auth/signup/route";
import * as signin from "@/app/api/auth/signin/route";
import * as briefRoute from "@/app/api/campaigns/[id]/brief/route";
import * as appRoute from "@/app/api/applications/[id]/route";
import * as applyRoute from "@/app/api/briefs/[id]/apply/route";
import * as creatorProfile from "@/app/api/creator/profile/route";
import * as creatorApp from "@/app/api/creator/applications/[id]/route";
import * as payouts from "@/app/api/creator/payouts/route";
import * as apiKeys from "@/app/api/api-keys/route";
import * as v1Briefs from "@/app/api/v1/briefs/route";
import * as v1Creators from "@/app/api/v1/creators/route";
import * as v1FromDocument from "@/app/api/v1/briefs/from-document/route";
import * as mcp from "@/app/api/mcp/route";
import { feeFor, parseUsd } from "@/lib/marketplace/fees";
import { verifyWebhook } from "@/lib/marketplace/stripe";
import { as, call, cookieJar, createCampaign, onboard, signOut, signUp, type TestUser } from "../harness";

type Creator = { token: string; userId: string; creatorId: string };

let seq = 0;
async function signUpCreator(label = "creator"): Promise<Creator> {
  cookieJar.clear();
  const email = `${label}-${Date.now()}-${seq++}@example.test`;
  const res = await call(signup.POST, { body: { name: `Casey ${label}`, email, password: "correct-horse-1", as: "creator" } });
  if (res.status !== 200) throw new Error(res.text);
  const user = await db.user.findUniqueOrThrow({ where: { email }, include: { creatorProfile: true } });
  return { token: cookieJar.get("ugc_session")!, userId: user.id, creatorId: user.creatorProfile!.id };
}
const asCreator = (c: Creator) => {
  cookieJar.clear();
  cookieJar.set("ugc_session", c.token);
};

async function rosterModel() {
  return db.ugcModel.create({
    data: {
      slug: `ai-test-${Date.now()}-${seq++}`,
      name: "Skye (AI)",
      isCore: true,
      status: "active",
      bio: "Skincare explainer. Calm and clear.",
      ageRange: "25-34",
      look: "test",
      languages: ["English"],
      niches: ["Skincare"],
      platforms: ["TikTok"],
      tone: ["Authentic testimonial"],
      styles: { create: { style: "realistic", status: "ready", previewUrl: "https://example.test/skye.png", assets: [] } },
    },
  });
}

async function newBrief(brand: TestUser, fields: Record<string, unknown> = {}) {
  const campaignId = await createCampaign(brand);
  as(brand);
  const saved = await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: "$200", slots: 2, ...fields } });
  expect(saved.status, saved.text).toBe(200);
  return { campaignId, briefId: saved.body.briefId as string };
}

async function publish(brand: TestUser, campaignId: string) {
  as(brand);
  return call(briefRoute.POST, { params: { id: campaignId }, body: { action: "publish" } });
}

const act = (brand: TestUser, id: string, body: Record<string, unknown>) => {
  as(brand);
  return call(appRoute.POST, { params: { id }, body });
};

describe("fees", () => {
  it("adds the fee on top for the brand; the creator keeps the full price", () => {
    expect(feeFor(10_000, 1800)).toBe(1800);
    expect(feeFor(2_500, 1800)).toBe(450);
    expect(parseUsd("$1,250.50")).toBe(125_050);
    expect(parseUsd("abc")).toBeNull();
  });
});

describe("creator accounts", () => {
  it("creates a creator with a public profile and no organization, and signs them in to /creator", async () => {
    const c = await signUpCreator("signup");
    const user = await db.user.findUniqueOrThrow({ where: { id: c.userId }, include: { memberships: true, creatorProfile: true } });
    expect(user.role).toBe("creator");
    expect(user.memberships).toHaveLength(0);
    expect(user.creatorProfile!.handle).toMatch(/^casey-signup/);
    signOut();
    const res = await call(signin.POST, { body: { email: user.email, password: "correct-horse-1" } });
    expect(res.body.next).toBe("/creator");
  });

  it("validates profile edits", async () => {
    const c = await signUpCreator("profile");
    asCreator(c);
    expect((await call(creatorProfile.PUT, { method: "PUT", body: { displayName: "Casey", rate: "lots" } })).status).toBe(400);
    expect((await call(creatorProfile.PUT, { method: "PUT", body: { displayName: "Casey", rate: 150, portfolio: ["http://insecure"] } })).status).toBe(400);
    const ok = await call(creatorProfile.PUT, { method: "PUT", body: { displayName: "Casey K", rate: "$150", niches: "skincare, beauty", platforms: ["TikTok", "Nope"] } });
    expect(ok.status).toBe(200);
    const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: c.creatorId } });
    expect(p.rateCents).toBe(15_000);
    expect(p.niches).toEqual(["skincare", "beauty"]);
    expect(p.platforms).toEqual(["TikTok"]);
  });
});

describe("paid brief: publish, apply, hire, escrow, review, release", () => {
  let brand: TestUser;
  let creator: Creator;
  let campaignId: string;
  let briefId: string;
  let appId: string;

  beforeAll(async () => {
    await rosterModel();
    brand = await signUp("mkt");
    await onboard(brand);
    creator = await signUpCreator("hire");
    ({ campaignId, briefId } = await newBrief(brand));
  });

  it("rejects a price below the minimum", async () => {
    as(brand);
    const res = await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: 2 } });
    expect(res.status).toBe(400);
  });

  it("doesn't take applications before publishing", async () => {
    asCreator(creator);
    const res = await call(applyRoute.POST, { params: { id: briefId }, body: { pitch: "I make calm skincare explainers for TikTok." } });
    expect(res.status).toBe(404);
  });

  it("publishing opens the brief and best-fit AI roster models apply on their own", async () => {
    const res = await publish(brand, campaignId);
    expect(res.status, res.text).toBe(200);
    const ai = await db.application.findMany({ where: { briefId, kind: "ai" } });
    expect(ai.length).toBeGreaterThan(0);
    expect(ai[0].amountCents).toBe(1_050); // 30 seconds at the per-second price, not the brief's $200
    expect(ai[0].feeCents).toBe(0);
  });

  it("a creator applies once, at the listed price", async () => {
    asCreator(creator);
    expect((await call(applyRoute.POST, { params: { id: briefId }, body: { pitch: "short" } })).status).toBe(400);
    const res = await call(applyRoute.POST, { params: { id: briefId }, body: { pitch: "I make calm skincare explainers for TikTok." } });
    expect(res.status, res.text).toBe(200);
    appId = res.body.applicationId;
    expect((await call(applyRoute.POST, { params: { id: briefId }, body: { pitch: "I make calm skincare explainers for TikTok." } })).status).toBe(409);
  });

  it("other organizations can't touch the application", async () => {
    const other = await signUp("intruder");
    const res = await act(other, appId, { action: "accept" });
    expect(res.status).toBe(404);
  });

  it("accepting makes a hire waiting for payment; the creator can't deliver yet", async () => {
    const res = await act(brand, appId, { action: "accept" });
    expect(res.body.hireStatus).toBe("awaiting_funding");
    asCreator(creator);
    const early = await call(creatorApp.POST, { params: { id: appId }, body: { action: "submit", videoUrl: "https://drive.example/v1" } });
    expect(early.status).toBe(409);
  });

  it("enforces the slot count", async () => {
    const ai = await db.application.findMany({ where: { briefId, kind: "ai", status: "applied" } });
    expect((await act(brand, ai[0].id, { action: "accept" })).status).toBe(200); // slot 2 of 2
    if (ai[1]) expect((await act(brand, ai[1].id, { action: "accept" })).status).toBe(409);
  });

  it("paying (simulated without Stripe) puts price + fee in escrow, once", async () => {
    const res = await act(brand, appId, { action: "fund" });
    expect(res.body.funded).toBe(true);
    expect((await act(brand, appId, { action: "fund" })).status).toBe(409);
    const ledger = await db.ledgerEntry.findMany({ where: { applicationId: appId } });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ kind: "charge", amountCents: 23_600, simulated: true });
  });

  it("the creator delivers; the brand asks for a revision with feedback", async () => {
    asCreator(creator);
    expect((await call(creatorApp.POST, { params: { id: appId }, body: { action: "submit", videoUrl: "not a url" } })).status).toBe(400);
    expect((await call(creatorApp.POST, { params: { id: appId }, body: { action: "submit", videoUrl: "https://drive.example/v1" } })).status).toBe(200);
    expect((await act(brand, appId, { action: "revision", feedback: "no" })).status).toBe(400);
    const rev = await act(brand, appId, { action: "revision", feedback: "Show the texture in the first 3 seconds." });
    expect(rev.body.hireStatus).toBe("revision_requested");
    asCreator(creator);
    await call(creatorApp.POST, { params: { id: appId }, body: { action: "submit", videoUrl: "https://drive.example/v2" } });
    const subs = await db.submission.findMany({ where: { applicationId: appId }, orderBy: { createdAt: "asc" } });
    expect(subs.map((s) => s.decision)).toEqual(["revision", null]);
  });

  it("approving releases the creator's full price and books the fee as revenue", async () => {
    const res = await act(brand, appId, { action: "approve" });
    expect(res.body.hireStatus).toBe("released");
    const ledger = await db.ledgerEntry.findMany({ where: { applicationId: appId }, orderBy: { kind: "asc" } });
    expect(ledger.map((l) => [l.kind, l.amountCents])).toEqual([["charge", 23_600], ["platform_revenue", 3_600], ["transfer", 20_000]]);
    expect((await act(brand, appId, { action: "approve" })).status).toBe(409);
  });

  it("the brand rates the creator once", async () => {
    expect((await act(brand, appId, { action: "rate", rating: 5 })).status).toBe(200);
    expect((await act(brand, appId, { action: "rate", rating: 4 })).status).toBe(409);
    const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: creator.creatorId } });
    expect([p.ratingSum, p.ratingCount]).toEqual([5, 1]);
  });

  it("cancelling a paid hire before delivery refunds it", async () => {
    const { campaignId: c2, briefId: b2 } = await newBrief(brand, { openTo: "human" });
    await publish(brand, c2);
    expect(await db.application.count({ where: { briefId: b2, kind: "ai" } })).toBe(0); // human-only brief
    asCreator(creator);
    const a = await call(applyRoute.POST, { params: { id: b2 }, body: { pitch: "Second brief, same calm explainer style." } });
    await act(brand, a.body.applicationId, { action: "accept" });
    await act(brand, a.body.applicationId, { action: "fund" });
    expect((await act(brand, a.body.applicationId, { action: "cancel" })).status).toBe(200);
    const kinds = (await db.ledgerEntry.findMany({ where: { applicationId: a.body.applicationId } })).map((l) => l.kind).sort();
    expect(kinds).toEqual(["charge", "refund"]);
  });

  it("dev payouts mark the creator verified", async () => {
    asCreator(creator);
    expect((await call(payouts.POST, { body: {} })).body.simulated).toBe(true);
    const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: creator.creatorId } });
    expect(p.payoutsEnabled && p.verifiedAt).toBeTruthy();
  });
});

describe("agent access (REST + MCP)", () => {
  let brand: TestUser;
  let key: string;

  const agentReq = (url: string, method: string, body?: unknown, k = key) =>
    new Request(`http://test.local${url}`, {
      method,
      headers: { authorization: `Bearer ${k}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeAll(async () => {
    brand = await signUp("agent");
    await onboard(brand);
    as(brand);
    const res = await call(apiKeys.POST, { body: { name: "Claude" } });
    key = res.body.key;
  });

  it("stores only a hash of the key and rejects bad keys", async () => {
    expect(key).toMatch(/^ugcm_/);
    expect(await db.apiKey.count({ where: { hash: key } })).toBe(0);
    expect((await v1Briefs.GET(agentReq("/api/v1/briefs", "GET", undefined, "ugcm_wrong"))).status).toBe(401);
  });

  it("an agent's brief waits for the owner's approval", async () => {
    const res = await v1Briefs.POST(
      agentReq("/api/v1/briefs", "POST", { title: "Serum hooks", product: "Calm Serum", description: "Show the texture and the morning routine.", price_usd: 150, slots: 3, platforms: ["TikTok"] }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.status).toBe("pending_approval");
    expect(body.approval_url).toContain("/campaigns/");
    const b = await db.brief.findUniqueOrThrow({ where: { id: body.brief_id } });
    expect(b.createdVia).toBe("api");
  });

  it("drafts a brief from a document, honouring overrides", async () => {
    const text = [
      "Glow Serum launch",
      "A vitamin C serum for dull skin. We want creators to show their morning routine and the texture on camera.",
      "Budget: $900 for 3 creators on TikTok and Instagram Reels.",
    ].join("\n\n");
    const res = await v1FromDocument.POST(
      agentReq("/api/v1/briefs/from-document", "POST", { text, title: "Glow Serum launch", source_url: "https://docs.example.com/launch/1", slots: 2 }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.status).toBe("pending_approval");
    expect(body.extracted.platforms).toEqual(expect.arrayContaining(["TikTok", "Instagram Reels"]));
    const b = await db.brief.findUniqueOrThrow({ where: { id: body.brief_id } });
    expect(b.slots).toBe(2);
    expect(body.extracted.price_usd).toBe(300); // $900 budget / 3 creators stated in the document
    expect(b.summary).toContain("https://docs.example.com/launch/1");
    expect((await v1FromDocument.POST(agentReq("/api/v1/briefs/from-document", "POST", { text: "too short" }))).status).toBe(400);
  });

  it("offline extraction tells a total budget from a per-creator price", async () => {
    const { extractBriefFromDocument } = await import("@/lib/marketplace/from-document");
    const total = await extractBriefFromDocument("Deliverables: 1 x 30s vertical video per creator.\n\nBudget: $900 for 3 creators.");
    expect(total).toMatchObject({ price_usd: 300, slots: 3 });
    const each = await extractBriefFromDocument("Budget: $150 per creator, 4 creators on TikTok.");
    expect(each).toMatchObject({ price_usd: 150, slots: 4 });
  });

  it("agents can't pay for hires", async () => {
    const { fundHire } = await import("@/lib/marketplace/service");
    const r = await fundHire({ orgId: brand.orgId, userId: null, via: "api" }, "any", "http://x");
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("searches the directory", async () => {
    const res = await v1Creators.GET(agentReq("/api/v1/creators?type=ai", "GET"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.creators.every((c: { kind: string }) => c.kind === "ai")).toBe(true);
  });

  it("speaks MCP: initialize, tools/list, tools/call", async () => {
    const init = await (await mcp.POST(agentReq("/api/mcp", "POST", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }))).json();
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect((await mcp.POST(agentReq("/api/mcp", "POST", { jsonrpc: "2.0", method: "notifications/initialized" }))).status).toBe(202);
    const list = await (await mcp.POST(agentReq("/api/mcp", "POST", { jsonrpc: "2.0", id: 2, method: "tools/list" }))).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain("create_brief");
    const called = await (await mcp.POST(agentReq("/api/mcp", "POST", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_briefs", arguments: {} } }))).json();
    expect(called.result.isError).toBe(false);
    expect(called.result.structuredContent.briefs.length).toBeGreaterThan(0);
  });
});

describe("Stripe webhook signatures", () => {
  it("accepts a valid v1 signature and rejects a tampered or stale one", () => {
    const secret = "whsec_test";
    const payload = JSON.stringify({ type: "x", data: { object: {} } });
    const t = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
    expect(verifyWebhook(payload, `t=${t},v1=${sig}`, secret)).toBeTruthy();
    expect(verifyWebhook(payload + " ", `t=${t},v1=${sig}`, secret)).toBeNull();
    expect(verifyWebhook(payload, `t=${t - 600},v1=${sig}`, secret)).toBeNull();
  });
});
