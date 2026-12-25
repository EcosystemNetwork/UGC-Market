import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { getUsage, reserveVideo, settleVideo } from "@/lib/plans";
import { reapStaleVideoJobs } from "@/lib/video/pipeline";
import * as billingRoute from "@/app/api/billing/route";
import * as videosRoute from "@/app/api/campaigns/[id]/videos/route";
import * as webhookRoute from "@/app/api/stripe/webhook/route";
import { as, call, createCampaign, flushJobs, onboard, signUp, type TestUser } from "../harness";

vi.mock("@/lib/video/fetch", () => ({
  firstUrl: () => null,
  downloadImage: async (_url: string, dest: string) => {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=256x256", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", dest]);
    return true;
  },
}));
vi.mock("@/lib/voice/elevenlabs", () => ({ getVoiceEngine: () => null }));

// A stand-in for the paid video model: makes real (tiny) clips, and fails when told to.
const model = vi.hoisted(() => ({ calls: 0, fail: (_n: number) => false as boolean }));
vi.mock("@/lib/video/provider", async (orig) => {
  const real = await orig<typeof import("@/lib/video/provider")>();
  const paid = {
    id: "test-model", label: "Test model", centsPerSecond: 15, speaks: true,
    renderClip: async (r: { seconds: number; outPath: string }) => {
      if (model.fail(++model.calls)) throw new real.VideoProviderError("model failed");
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=blue:s=108x192:r=5:d=${r.seconds}`, "-c:v", "libx264", "-preset", "ultrafast", r.outPath]);
    },
  };
  return { ...real, getVideoProvider: () => paid, finalsAvailable: () => true };
});

const storage = mkdtempSync(path.join(os.tmpdir(), "ugc-seconds-test-"));
beforeAll(() => void (process.env.VIDEO_STORAGE_DIR = storage));
afterAll(() => rmSync(storage, { recursive: true, force: true }));
beforeEach(() => {
  model.calls = 0;
  model.fail = () => false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup(name: string, sub: { plan?: string; videoSeconds?: number }) {
  const u = await signUp(name);
  await onboard(u);
  const id = await createCampaign(u);
  await db.subscription.upsert({ where: { organizationId: u.orgId }, create: { organizationId: u.orgId, ...sub }, update: sub });
  const m = await db.ugcModel.create({
    data: {
      slug: `${name}-${Date.now()}`, name: "Presenter", isCore: true, status: "active", bio: "Test", ageRange: "25-34", look: "short hair",
      languages: ["en"], niches: [], platforms: [], tone: [],
      styles: { create: [{ style: "realistic", status: "ready", previewUrl: "https://example.com/p.jpg", assets: [] }] },
    },
  });
  as(u);
  const render = (body: object = {}) => call(videosRoute.POST, { params: { id }, body: { templateKey: "talking-head", modelId: m.id, style: "realistic", seconds: 30, ...body } });
  return { u, id, render };
}
const balance = async (u: TestUser) => {
  const x = await getUsage(u.orgId);
  return { plan: x.planSecondsLeft, bought: x.purchasedSeconds };
};
const makeJob = (orgId: string, campaignId: string) => (tx: { aIJob: typeof db.aIJob }, charge: object) =>
  tx.aIJob.create({ data: { organizationId: orgId, campaignId, jobType: "video", inputData: { billing: "paid", seconds: 40, charge }, outputData: {} } });

describe("final renders are paid by the second", () => {
  it("uses plan seconds first and charges only what was delivered", async () => {
    const { u, render } = await setup("sec-ok", { plan: "starter", videoSeconds: 100 });
    const r = await render();
    expect(r.status, r.text).toBe(200);
    expect(await balance(u)).toEqual({ plan: 30, bought: 100 }); // reserved while it renders
    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: r.body.jobId } });
    expect(job.errorMessage).toBeNull();
    const { billedSeconds, seconds } = job.outputData as { billedSeconds: number; seconds: number };
    expect(billedSeconds).toBeLessThanOrEqual(30);
    expect(seconds).toBeGreaterThan(billedSeconds); // the end card is free
    expect(await balance(u)).toEqual({ plan: 60 - billedSeconds, bought: 100 });
  }, 90_000);

  it("retries a bad clip once; a clip that keeps failing fails a short video for free, without rendering the rest", async () => {
    const { u, render } = await setup("sec-fail", { videoSeconds: 100 });
    model.fail = (n) => n === 1;
    const ok = await render();
    await flushJobs();
    expect((await db.aIJob.findUniqueOrThrow({ where: { id: ok.body.jobId } })).status).toBe("succeeded");
    const before = await balance(u);

    model.calls = 0;
    model.fail = () => true;
    const bad = await render();
    expect((await balance(u)).bought).toBe(before.bought - 30);
    await flushJobs();
    expect((await db.aIJob.findUniqueOrThrow({ where: { id: bad.body.jobId } })).status).toBe("failed");
    expect(await balance(u)).toEqual(before);
    expect(model.calls).toBeLessThanOrEqual(6); // at most the 3 clips in flight, twice each
  }, 90_000);

  it("refuses bad lengths, lengths beyond the balance, and long videos without an AI writer", async () => {
    const { u, render } = await setup("sec-no", { videoSeconds: 20 });
    for (const seconds of [0, 7, 12.5, 1201, "abc"]) expect((await render({ seconds })).status, String(seconds)).toBe(400);
    const short = await render();
    expect(short.status).toBe(402);
    expect(short.body.error).toMatch(/needs 30 sec and you have 20 sec/);
    expect((await render({ seconds: 300 })).status).toBe(501);
    expect(await balance(u)).toEqual({ plan: 0, bought: 20 });
  });

  it("two renders at once can't spend the same seconds, and a render settles only once", async () => {
    const { u, id } = await setup("sec-race", { plan: "starter", videoSeconds: 0 });
    const rs = await Promise.all([1, 2, 3].map(() => reserveVideo(u.orgId, 40, makeJob(u.orgId, id) as never)));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    const job = rs.find((r) => r.ok)!;
    const jobId = (job as { job: { id: string } }).job.id;
    expect(await settleVideo(jobId, { status: "failed", message: "x" })).toBe(true);
    expect(await settleVideo(jobId, { status: "succeeded", seconds: 40, data: {} })).toBe(false);
    expect(await balance(u)).toEqual({ plan: 60, bought: 0 });
  });

  it("gives seconds back when a restart interrupts a render, but leaves a long one time to finish", async () => {
    const { u, id } = await setup("sec-reap", { videoSeconds: 1300 });
    const make = async (seconds: number, minutesAgo: number) => {
      const r = await reserveVideo(u.orgId, seconds, (tx, charge) =>
        tx.aIJob.create({ data: { organizationId: u.orgId, campaignId: id, jobType: "video", status: "running", createdAt: new Date(Date.now() - minutesAgo * 60_000), inputData: { billing: "paid", seconds, charge }, outputData: {} } }));
      if (!r.ok) throw new Error(r.reason);
    };
    await make(30, 60);
    await make(1200, 60);
    await reapStaleVideoJobs(id);
    expect(await balance(u)).toEqual({ plan: 0, bought: 100 });
  });
});

describe("Stripe billing", () => {
  const SECRET = "whsec_test";
  let sent: { method: string; path: string; body: string }[];
  let live: Record<string, unknown>;
  beforeEach(() => {
    sent = [];
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_stub");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const p = new URL(url).pathname.replace("/v1", "");
      sent.push({ method: String(init.method), path: p, body: decodeURIComponent(String(init.body ?? "")) });
      if (p.startsWith("/checkout")) return Response.json({ id: "cs", url: "https://checkout.stripe.test/x" });
      return Response.json(p.startsWith("/subscriptions") ? live : { id: "prod_1" });
    });
  });
  const event = (type: string, object: object) => {
    const payload = JSON.stringify({ type, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac("sha256", SECRET).update(`${t}.${payload}`).digest("hex");
    return webhookRoute.POST(new Request("http://t/api", { method: "POST", body: payload, headers: { "stripe-signature": `t=${t},v1=${sig}` } }));
  };

  it("adds a pack once, only after it's paid", async () => {
    const { u } = await setup("st-pack", {});
    const r = await call(billingRoute.POST, { body: { pack: "min5" } });
    expect(r.body.checkoutUrl).toContain("checkout.stripe.test");
    expect(sent[0].body).toContain("[unit_amount]=9900");
    expect((await balance(u)).bought).toBe(0);
    const session = { id: `cs_${u.orgId}`, amount_total: 9900, metadata: { kind: "seconds", organizationId: u.orgId, pack: "min5" } };
    await event("checkout.session.completed", { ...session, payment_status: "unpaid" });
    expect((await balance(u)).bought).toBe(0);
    for (let i = 0; i < 2; i++) expect((await event("checkout.session.completed", { ...session, payment_status: "paid" })).status).toBe(200);
    expect((await balance(u)).bought).toBe(300);
  });

  it("starts, upgrades, cancels and ends a plan", async () => {
    const { u, id } = await setup("st-plan", {});
    const subId = `sub_${u.orgId}`;
    const start = Math.floor(Date.now() / 1000) - 3600;
    const state = (plan: string, x: object = {}) => ({ id: subId, status: "active", cancel_at_period_end: false, metadata: { organizationId: u.orgId, plan }, items: { data: [{ id: "si_1", current_period_start: start }] }, ...x });

    expect((await call(billingRoute.POST, { body: { plan: "growth" } })).body.checkoutUrl).toBeTruthy();
    expect((await getUsage(u.orgId)).plan).toBe("free");
    live = state("growth");
    await event("checkout.session.completed", { id: "cs_p", payment_status: "paid", subscription: subId, metadata: { kind: "plan" } });
    expect(await getUsage(u.orgId)).toMatchObject({ plan: "growth", planSecondsLeft: 200 });

    // Use 40 seconds, then upgrade: a full charge today, a fresh allowance, and the unused 160 seconds are kept.
    const r = await reserveVideo(u.orgId, 40, makeJob(u.orgId, id) as never);
    if (!r.ok) throw new Error(r.reason);
    await db.aIJob.update({ where: { id: r.job.id }, data: { status: "succeeded", createdAt: new Date(Date.now() - 60_000) } });
    live = state("agency", { items: { data: [{ id: "si_1", current_period_start: Math.floor(Date.now() / 1000) }] } });
    expect((await call(billingRoute.POST, { body: { plan: "agency" } })).status).toBe(200);
    const upgrade = sent.find((c) => c.method === "POST" && c.path === `/subscriptions/${subId}`)!.body;
    expect(upgrade).toContain("billing_cycle_anchor=now");
    expect(upgrade).toContain("[unit_amount]=14900");
    expect(await getUsage(u.orgId)).toMatchObject({ plan: "agency", planSecondsLeft: 540, purchasedSeconds: 160 });

    live = state("agency", { cancel_at_period_end: true });
    expect((await call(billingRoute.POST, { body: { plan: "free" } })).body.message).toMatch(/stays active/);
    expect(await getUsage(u.orgId)).toMatchObject({ plan: "agency", canceling: true });

    live = state("agency", { status: "canceled" });
    await event("customer.subscription.deleted", { id: subId });
    expect(await getUsage(u.orgId)).toMatchObject({ plan: "free", canceling: false, purchasedSeconds: 160 });
  });
});
