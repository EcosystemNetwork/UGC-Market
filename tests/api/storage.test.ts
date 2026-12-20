import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as videoRoute from "@/app/api/videos/[id]/route";
import * as notifications from "@/app/api/notifications/route";
import { saveDelivery, deliveryFile, parseDeliveryRef } from "@/lib/marketplace/deliveries";
import { bucketEnabled, copyStoredTo, deleteStored, moveToBucket, serveStored } from "@/lib/storage";
import { as, call, createCampaign, onboard, signOut, signUp } from "../harness";

// A tiny in-memory S3: enough to check paths, signing headers, lengths and Range pass-through.
const objects = new Map<string, Buffer>();
let failPuts = false;
let lastAuth = "";
const server = http.createServer((req, res) => {
  lastAuth = req.headers.authorization ?? "";
  const key = decodeURIComponent(req.url!);
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (req.method === "PUT") {
      // Real S3 refuses uploads without a Content-Length.
      if (failPuts || !req.headers["content-length"]) return void res.writeHead(failPuts ? 503 : 411).end();
      objects.set(key, Buffer.concat(chunks));
      return void res.writeHead(200).end();
    }
    const obj = objects.get(key);
    if (req.method === "DELETE") return void (objects.delete(key), res.writeHead(204).end());
    if (!obj) return void res.writeHead(404).end();
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    if (!m) return void res.writeHead(200, { "content-length": obj.length }).end(obj);
    const part = obj.subarray(Number(m[1]), Number(m[2]) + 1);
    res.writeHead(206, { "content-length": part.length, "content-range": `bytes ${m[1]}-${m[2]}/${obj.length}` }).end(part);
  });
});

const dir = mkdtempSync(path.join(os.tmpdir(), "ugc-storage-test-"));
const S3 = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_ENDPOINT"];
const useBucket = () => {
  process.env.S3_BUCKET = "media";
  process.env.S3_ACCESS_KEY_ID = "test-id";
  process.env.S3_SECRET_ACCESS_KEY = "test-secret";
  process.env.S3_ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
beforeAll(async () => {
  process.env.DELIVERY_STORAGE_DIR = path.join(dir, "deliveries");
  process.env.VIDEO_STORAGE_DIR = path.join(dir, "videos");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterEach(() => {
  failPuts = false;
  for (const k of S3) delete process.env[k];
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(200, 7)]);
const get = (range?: string) => new Request("http://test.local/f", { headers: range ? { range } : {} });

describe("file storage", () => {
  it("keeps files on disk when no bucket is configured", async () => {
    const f = { key: "videos/a.mp4", local: path.join(dir, "a.mp4") };
    writeFileSync(f.local, MP4);
    expect(bucketEnabled()).toBe(false);
    await moveToBucket(f, "video/mp4");
    expect(existsSync(f.local)).toBe(true);
    const tail = await serveStored(get("bytes=-5"), f, {});
    expect([tail.status, (await tail.arrayBuffer()).byteLength]).toEqual([206, 5]);
  });

  it("moves files to the bucket, streams them back with Range, copies and deletes them", async () => {
    useBucket();
    const f = { key: "videos/org 1/b.mp4", local: path.join(dir, "b.mp4") };
    writeFileSync(f.local, MP4);
    await moveToBucket(f, "video/mp4");
    expect(lastAuth).toMatch(/^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(existsSync(f.local)).toBe(false);
    expect(objects.get("/media/videos/org 1/b.mp4")!.equals(MP4)).toBe(true);

    const full = await serveStored(get(), f, { "Content-Type": "video/mp4" });
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await full.arrayBuffer()).equals(MP4)).toBe(true);
    const part = await serveStored(get("bytes=4-11"), f, {});
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 4-11/${MP4.length}`);
    expect(Buffer.from(await part.arrayBuffer()).toString()).toBe("ftypisom");

    const copy = path.join(dir, "copy.mp4");
    expect(await copyStoredTo(f, copy)).toBe(true);
    expect((await readFile(copy)).equals(MP4)).toBe(true);
    await deleteStored(f);
    expect((await serveStored(get(), f, {})).status).toBe(404);
  });

  it("still serves a file that is only on disk after a bucket is added", async () => {
    useBucket();
    const f = { key: "videos/old.mp4", local: path.join(dir, "old.mp4") };
    writeFileSync(f.local, MP4);
    expect((await serveStored(get(), f, {})).status).toBe(200);
  });

  it("stores creator deliveries in the bucket, and reports a failed upload instead of losing it silently", async () => {
    useBucket();
    const ok = await saveDelivery("app1", new Response(new Uint8Array(MP4)).body);
    if ("error" in ok) throw new Error(ok.error);
    const { applicationId, name } = parseDeliveryRef(ok.ref)!;
    expect(objects.has(`/media/deliveries/app1/${name}`)).toBe(true);
    expect(existsSync(deliveryFile(applicationId, name)!.local)).toBe(false);
    failPuts = true;
    expect(await saveDelivery("app1", new Response(new Uint8Array(MP4)).body)).toMatchObject({ status: 502 });
  });
});

describe("admin playback of AI videos", () => {
  it("lets a platform admin watch a render only once its hire is disputed", async () => {
    const brand = await signUp("play-brand");
    await onboard(brand);
    const campaignId = await createCampaign(brand);
    writeFileSync(path.join(dir, "r.mp4"), MP4);
    process.env.VIDEO_STORAGE_DIR = dir;
    const job = await db.aIJob.create({ data: { organizationId: brand.orgId, campaignId, jobType: "video", status: "succeeded", inputData: {}, outputData: { file: "r.mp4" } } });
    const brief = await db.brief.create({
      data: { campaignId, organizationId: brand.orgId, title: "T", summary: "S", deliverables: [], platforms: [], niches: [], priceCents: 5000, slots: 1, feeBps: 1800, status: "open" },
    });
    const app = await db.application.create({
      data: { briefId: brief.id, kind: "ai", status: "accepted", hireStatus: "submitted", amountCents: 5000, feeCents: 900, submissions: { create: { videoUrl: `/api/videos/${job.id}` } } },
    });
    const admin = await signUp("play-admin");
    await db.user.update({ where: { id: admin.userId }, data: { role: "admin" } });
    const other = await signUp("play-other");
    const view = () => call(videoRoute.GET, { method: "GET", params: { id: job.id } }).then((r) => r.status);

    as(brand);
    expect(await view()).toBe(200);
    as(admin);
    expect(await view()).toBe(404);
    await db.application.update({ where: { id: app.id }, data: { hireStatus: "disputed", disputeReason: "Wrong product shown." } });
    expect(await view()).toBe(200);
    as(other);
    expect(await view()).toBe(404);
    signOut();
    expect(await view()).toBe(401);
  });
});

describe("updates", () => {
  it("marks only the signed-in user's notifications read", async () => {
    const a = await signUp("note-a");
    const b = await signUp("note-b");
    const mk = (userId: string) => db.notification.create({ data: { userId, kind: "application.new", subject: "s", body: "b" } });
    const [a1, , b1] = [await mk(a.userId), await mk(a.userId), await mk(b.userId)];
    as(a);
    expect((await call(notifications.POST, { body: {} })).status).toBe(400);
    expect((await call(notifications.POST, { body: { id: b1.id } })).body.marked).toBe(0);
    expect((await call(notifications.POST, { body: { id: a1.id } })).body.marked).toBe(1);
    expect((await call(notifications.POST, { body: { all: true } })).body.marked).toBe(1);
    expect((await db.notification.findUniqueOrThrow({ where: { id: b1.id } })).readAt).toBeNull();
    signOut();
    expect((await call(notifications.POST, { body: { all: true } })).status).toBe(401);
  });
});
