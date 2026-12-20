import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as signup from "@/app/api/auth/signup/route";
import * as briefRoute from "@/app/api/campaigns/[id]/brief/route";
import * as appRoute from "@/app/api/applications/[id]/route";
import * as applyRoute from "@/app/api/briefs/[id]/apply/route";
import * as creatorApp from "@/app/api/creator/applications/[id]/route";
import * as uploadRoute from "@/app/api/creator/applications/[id]/upload/route";
import * as deliveryRoute from "@/app/api/deliveries/[app]/[file]/route";
import * as cron from "@/app/api/cron/marketplace/route";
import * as adminDispute from "@/app/api/admin/disputes/[id]/route";
import { sweepOverdueReviews } from "@/lib/marketplace/service";
import { videoExt } from "@/lib/marketplace/deliveries";
import { as, call, cookieJar, createCampaign, flushJobs, onboard, signUp, type TestUser } from "../harness";

const storage = mkdtempSync(path.join(os.tmpdir(), "ugc-deliveries-test-"));
beforeAll(() => {
  process.env.DELIVERY_STORAGE_DIR = storage;
});
afterAll(() => rmSync(storage, { recursive: true, force: true }));

type Creator = { token: string; userId: string; creatorId: string };
let seq = 0;
async function signUpCreator(label: string): Promise<Creator> {
  cookieJar.clear();
  const email = `ops-${label}-${Date.now()}-${seq++}@example.test`;
  const res = await call(signup.POST, { body: { name: `Ops ${label}`, email, password: "correct-horse-1", as: "creator" } });
  if (res.status !== 200) throw new Error(res.text);
  const user = await db.user.findUniqueOrThrow({ where: { email }, include: { creatorProfile: true } });
  return { token: cookieJar.get("ugc_session")!, userId: user.id, creatorId: user.creatorProfile!.id };
}
const asCreator = (c: Creator) => {
  cookieJar.clear();
  cookieJar.set("ugc_session", c.token);
};
const act = (brand: TestUser, id: string, body: Record<string, unknown>) => {
  as(brand);
  return call(appRoute.POST, { params: { id }, body });
};

/** A brand with an open human-only brief and one creator hired and paid. Returns the hire's application id. */
async function fundedHire(brand: TestUser, creator: Creator) {
  const campaignId = await createCampaign(brand);
  as(brand);
  const saved = await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: 100, slots: 3, openTo: "human" } });
  await call(briefRoute.POST, { params: { id: campaignId }, body: { action: "publish" } });
  asCreator(creator);
  const applied = await call(applyRoute.POST, { params: { id: saved.body.briefId }, body: { pitch: "Calm, honest skincare videos for TikTok." } });
  const id = applied.body.applicationId as string;
  await act(brand, id, { action: "accept" });
  await act(brand, id, { action: "fund" });
  return id;
}

// Smallest thing that looks like an MP4: a 'ftyp' box header.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(200, 7)]);

function uploadReq(id: string, body: Buffer, note = "") {
  return uploadRoute.POST(new Request(`http://test.local/api/creator/applications/${id}/upload?note=${encodeURIComponent(note)}`, { method: "POST", body: new Uint8Array(body) }), {
    params: Promise.resolve({ id }),
  } as never);
}
function getDelivery(ref: string, range?: string) {
  const [app, file] = ref.replace("/api/deliveries/", "").split("/");
  return deliveryRoute.GET(new Request(`http://test.local${ref}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ app, file }) } as never);
}

describe("video uploads", () => {
  let brand: TestUser;
  let creator: Creator;
  let appId: string;

  beforeAll(async () => {
    brand = await signUp("ops-up");
    await onboard(brand);
    creator = await signUpCreator("up");
    appId = await fundedHire(brand, creator);
  });

  it("recognises video containers by their bytes", () => {
    expect(videoExt(MP4)).toBe("mp4");
    expect(videoExt(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe("webm");
    expect(videoExt(Buffer.from("not a video at all"))).toBeNull();
  });

  it("rejects files that aren't videos", async () => {
    asCreator(creator);
    const res = await uploadReq(appId, Buffer.from("<html>definitely not a video</html>"));
    expect(res.status).toBe(415);
  });

  it("stores the upload, submits it, and serves it only to the brand and the creator, with Range", async () => {
    asCreator(creator);
    const res = await uploadReq(appId, MP4, "First cut");
    expect(res.status, await res.clone().text()).toBe(200);
    const sub = await db.submission.findFirstOrThrow({ where: { applicationId: appId } });
    expect(sub.videoUrl).toMatch(/^\/api\/deliveries\/.+\.mp4$/);
    expect(sub.note).toBe("First cut");
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).hireStatus).toBe("submitted");

    as(brand);
    const full = await getDelivery(sub.videoUrl);
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer()).equals(MP4)).toBe(true);
    const part = await getDelivery(sub.videoUrl, "bytes=0-9");
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(10);

    asCreator(creator);
    expect((await getDelivery(sub.videoUrl)).status).toBe(200);
    const other = await signUp("ops-snoop");
    as(other);
    expect((await getDelivery(sub.videoUrl)).status).toBe(404);
  });

  it("won't accept another hire's upload as a link", async () => {
    const second = await signUpCreator("up2");
    const otherApp = await fundedHire(brand, second);
    const sub = await db.submission.findFirstOrThrow({ where: { applicationId: appId } });
    // The second creator tries to deliver the first creator's uploaded file as their own.
    asCreator(second);
    const res = await call(creatorApp.POST, { params: { id: otherApp }, body: { action: "submit", videoUrl: sub.videoUrl } });
    expect(res.status).toBe(400);
  });
});

describe("auto-approve after the review window", () => {
  it("approves and pays a video the brand hasn't reviewed in time, and tells both sides", async () => {
    const brand = await signUp("ops-auto");
    await onboard(brand);
    const creator = await signUpCreator("auto");
    const id = await fundedHire(brand, creator);
    asCreator(creator);
    await call(creatorApp.POST, { params: { id }, body: { action: "submit", videoUrl: "https://drive.example/auto" } });

    expect(await sweepOverdueReviews({ creatorId: creator.creatorId })).toBe(0); // still inside the window
    await db.submission.updateMany({ where: { applicationId: id }, data: { createdAt: new Date(Date.now() - 5 * 24 * 3600 * 1000) } });
    expect(await sweepOverdueReviews({ creatorId: creator.creatorId })).toBe(1);

    const app = await db.application.findUniqueOrThrow({ where: { id }, include: { submissions: true } });
    expect(app.hireStatus).toBe("released");
    expect(app.submissions[0].feedback).toMatch(/automatically/);
    const kinds = (await db.notification.findMany({ where: { kind: { in: ["hire.auto_approved", "hire.released"] } } })).map((n) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(["hire.auto_approved", "hire.released"]));
  });

  it("the cron endpoint needs the secret", async () => {
    process.env.CRON_SECRET = "cron-test-secret";
    const bad = await cron.POST(new Request("http://test.local/api/cron/marketplace", { method: "POST", headers: { authorization: "Bearer nope" } }));
    expect(bad.status).toBe(401);
    const ok = await cron.POST(new Request("http://test.local/api/cron/marketplace", { method: "POST", headers: { authorization: "Bearer cron-test-secret" } }));
    expect(ok.status).toBe(200);
    expect(typeof (await ok.json()).autoApproved).toBe("number");
  });
});

describe("dispute resolution", () => {
  let brand: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    brand = await signUp("ops-dispute");
    await onboard(brand);
    admin = await signUp("ops-admin");
    await db.user.update({ where: { id: admin.userId }, data: { role: "admin" } });
  });

  async function disputed() {
    const creator = await signUpCreator("disp");
    const id = await fundedHire(brand, creator);
    asCreator(creator);
    await call(creatorApp.POST, { params: { id }, body: { action: "submit", videoUrl: "https://drive.example/d" } });
    expect((await act(brand, id, { action: "dispute", reason: "The video shows a different product." })).status).toBe(200);
    return { id, creator };
  }

  it("is admin-only, needs a note, and paying the creator releases escrow", async () => {
    const { id } = await disputed();
    as(brand);
    expect((await call(adminDispute.POST, { params: { id }, body: { outcome: "release", note: "Looks fine to us." } })).status).toBe(404);
    as(admin);
    expect((await call(adminDispute.POST, { params: { id }, body: { outcome: "release", note: "short" } })).status).toBe(400);
    const res = await call(adminDispute.POST, { params: { id }, body: { outcome: "release", note: "The product shown matches the brief." } });
    expect(res.body.hireStatus).toBe("released");
    const app = await db.application.findUniqueOrThrow({ where: { id } });
    expect(app.disputeResolution).toBe("released");
    const kinds = (await db.ledgerEntry.findMany({ where: { applicationId: id } })).map((l) => l.kind).sort();
    expect(kinds).toEqual(["charge", "platform_revenue", "transfer"]);
  });

  it("refunding the brand returns price + fee", async () => {
    const { id } = await disputed();
    as(admin);
    const res = await call(adminDispute.POST, { params: { id }, body: { outcome: "refund", note: "Wrong product; refunding the brand." } });
    expect(res.body.hireStatus).toBe("refunded");
    const refund = await db.ledgerEntry.findFirstOrThrow({ where: { applicationId: id, kind: "refund" } });
    expect(refund.amountCents).toBe(10_000 + 1_800);
    expect((await call(adminDispute.POST, { params: { id }, body: { outcome: "refund", note: "Wrong product; refunding the brand." } })).status).toBe(409);
  });

  it("disputed hires are never auto-approved", async () => {
    const { id } = await disputed();
    await db.submission.updateMany({ where: { applicationId: id }, data: { createdAt: new Date(Date.now() - 30 * 24 * 3600 * 1000) } });
    await sweepOverdueReviews();
    expect((await db.application.findUniqueOrThrow({ where: { id } })).hireStatus).toBe("disputed");
  });
});

describe("notifications", () => {
  it("records each step for the right people and emails them after the response (logged without a provider)", async () => {
    const brand = await signUp("ops-notes");
    await onboard(brand);
    const creator = await signUpCreator("notes");
    await fundedHire(brand, creator);
    await flushJobs();
    const toCreator = await db.notification.findMany({ where: { userId: creator.userId }, orderBy: { createdAt: "asc" } });
    expect(toCreator.map((n) => n.kind)).toEqual(["application.accepted", "hire.funded"]);
    expect(toCreator.every((n) => n.emailedAt && !n.emailError)).toBe(true);
    const toBrand = await db.notification.findMany({ where: { userId: brand.userId } });
    expect(toBrand.map((n) => n.kind)).toEqual(["application.new"]);
    expect(toBrand[0].link).toMatch(/^\/campaigns\/.+#brief$/);
  });
});
