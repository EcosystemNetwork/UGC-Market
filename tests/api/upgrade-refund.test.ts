import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { changePlan } from "@/lib/billing";
import { getUsage, reserveVideo, settleVideo } from "@/lib/plans";
import { createCampaign, onboard, signUp } from "../harness";

/** Renders that are still running when their organization upgrades (growth: 200 seconds a month, agency: 540). */
describe("upgrading while a render is running", () => {
  let live: object;
  let duringUpgrade: () => Promise<unknown>;
  beforeEach(() => {
    duringUpgrade = async () => {};
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_stub");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const upgrade = init.method === "POST" && url.includes("/subscriptions/");
      if (upgrade) await duringUpgrade();
      return Response.json(url.includes("/subscriptions/") ? live : { id: "prod_1" });
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function start(name: string, seconds: number, videoSeconds = 0) {
    const u = await signUp(name);
    await onboard(u);
    const campaignId = await createCampaign(u);
    const id = `sub_${u.orgId}`;
    const data = { plan: "growth", providerSubscriptionId: id, periodStart: new Date(Date.now() - 3_600_000), videoSeconds };
    await db.subscription.upsert({ where: { organizationId: u.orgId }, create: { organizationId: u.orgId, ...data }, update: data });
    const r = await reserveVideo(u.orgId, seconds, (tx, charge) =>
      tx.aIJob.create({ data: { organizationId: u.orgId, campaignId, jobType: "video", createdAt: new Date(Date.now() - 60_000), inputData: { billing: "paid", seconds, charge }, outputData: {} } }));
    if (!r.ok) throw new Error(r.reason);
    const now = Math.floor(Date.now() / 1000);
    live = { id, status: "active", cancel_at_period_end: false, metadata: { organizationId: u.orgId, plan: "agency" }, items: { data: [{ id: "si", current_period_start: now }] } };
    const upgrade = async () => expect(await changePlan(u.orgId, "agency", "http://t")).toMatchObject({ ok: true });
    const usage = async () => {
      const x = await getUsage(u.orgId);
      return { plan: x.planSecondsLeft, bought: x.purchasedSeconds };
    };
    return { orgId: u.orgId, jobId: r.job.id, upgrade, usage };
  }

  it("returns a failed render's plan seconds, once", async () => {
    const t = await start("up-fail", 40);
    await t.upgrade();
    expect(await t.usage()).toEqual({ plan: 540, bought: 160 });
    for (const first of [true, false]) expect(await settleVideo(t.jobId, { status: "failed", message: "x" })).toBe(first);
    expect(await t.usage()).toEqual({ plan: 540, bought: 200 });
  });

  it("returns them when the render held the whole allowance and purchased seconds too", async () => {
    const t = await start("up-all", 230, 50);
    await t.upgrade();
    expect(await t.usage()).toEqual({ plan: 540, bought: 20 });
    await settleVideo(t.jobId, { status: "failed", message: "x" });
    expect(await t.usage()).toEqual({ plan: 540, bought: 250 });
  });

  it("returns only what a shorter finished video didn't use", async () => {
    const t = await start("up-short", 40);
    await t.upgrade();
    await settleVideo(t.jobId, { status: "succeeded", seconds: 30, data: {} });
    expect(await t.usage()).toEqual({ plan: 540, bought: 170 });
  });

  it("counts a render that fails while Stripe is taking the upgrade payment once", async () => {
    const t = await start("up-mid", 40);
    duringUpgrade = () => settleVideo(t.jobId, { status: "failed", message: "x" });
    await t.upgrade();
    expect(await t.usage()).toEqual({ plan: 540, bought: 200 });
  });

  it("doesn't turn last month's plan seconds into purchased ones on an ordinary renewal", async () => {
    const t = await start("up-renew", 40);
    await db.subscription.update({ where: { organizationId: t.orgId }, data: { periodStart: new Date() } });
    await settleVideo(t.jobId, { status: "failed", message: "x" });
    expect(await t.usage()).toEqual({ plan: 200, bought: 0 });
  });
});
