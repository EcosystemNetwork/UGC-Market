import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as modelsRoute from "@/app/api/models/route";
import * as modelRoute from "@/app/api/models/[id]/route";
import * as uploadRoute from "@/app/api/uploads/[file]/route";
import * as shortlistRoute from "@/app/api/campaigns/[id]/models/route";
import * as videosRoute from "@/app/api/campaigns/[id]/videos/route";
import { searchDirectory } from "@/lib/marketplace/creators";
import { as, call, createCampaign, flushJobs, onboard, signUp, type TestUser } from "../harness";

// Own models must render from storage, so any attempt to download the presenter fails.
vi.mock("@/lib/video/fetch", () => ({ downloadImage: async () => false }));

const tmp = mkdtempSync(path.join(os.tmpdir(), "ugc-own-models-"));
let png: Buffer;
beforeAll(() => {
  process.env.UPLOAD_STORAGE_DIR = path.join(tmp, "uploads");
  process.env.VIDEO_STORAGE_DIR = path.join(tmp, "videos");
  process.env.VIDEO_PROVIDER = "mock";
  const file = path.join(tmp, "p.png");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=640x800", "-frames:v", "1", file]);
  png = readFileSync(file);
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const image = () => new File([new Uint8Array(png)], "p.png", { type: "image/png" });
const pdf = () => new File(["%PDF-1.4 signed release"], "release.pdf", { type: "application/pdf" });

async function post(fields: Record<string, string | File | null>, id?: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== null) form.append(k, v);
  const req = new Request("http://test.local/api", { method: "POST", body: form });
  const res = await (id ? modelRoute.POST(req, { params: Promise.resolve({ id }) } as never) : modelsRoute.POST(req));
  return { status: res.status, body: (await res.json()) as { id: string; error?: string } };
}
const base = () => ({ name: "Robin", ageRange: "25-34", origin: "synthetic", niches: "skincare, yoga", platforms: "TikTok", rights: "yes", image_realistic: image() });
const load = (id: string) => db.ugcModel.findUniqueOrThrow({ where: { id }, include: { styles: { orderBy: { style: "asc" } } } });
const onDisk = (u: TestUser, ref: string) => existsSync(path.join(tmp, "uploads", u.orgId, path.basename(ref)));

async function brand(label: string) {
  const u = await signUp(label);
  await onboard(u);
  as(u);
  return u;
}

describe("uploading your own models", () => {
  it("saves a model privately and renders a video from its stored image", async () => {
    const u = await brand("own-render");
    const { status, body } = await post(base());
    expect(status, body.error).toBe(200);
    const m = await load(body.id);
    expect(m).toMatchObject({ isCore: false, ownerOrgId: u.orgId, status: "active", consentRef: null, niches: ["skincare", "yoga"], platforms: ["TikTok"] });
    const ref = m.styles[0].previewUrl!;
    expect(onDisk(u, ref)).toBe(true);
    expect((await searchDirectory({ type: "ai" }, 500)).some((c) => c.handle === m.slug)).toBe(false);

    const id = await createCampaign(u);
    expect((await call(shortlistRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic" } })).status).toBe(200);
    const start = await call(videosRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic", templateKey: "unboxing", prompt: "Show the box", preview: true } });
    expect(start.status, start.text).toBe(200);
    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("succeeded");

    // Another organization can't see the image, edit the model or cast it.
    const other = await brand("own-other");
    expect((await call(uploadRoute.GET, { method: "GET", params: { file: path.basename(ref) } })).status).toBe(404);
    expect((await call(modelRoute.PATCH, { method: "PATCH", params: { id: m.id }, body: { status: "paused" } })).status).toBe(404);
    expect((await call(modelRoute.DELETE, { method: "DELETE", params: { id: m.id } })).status).toBe(404);
    expect((await post({ rights: "yes", image_anime: image() }, m.id)).status).toBe(404);
    const theirs = await createCampaign(other);
    expect((await call(shortlistRoute.POST, { params: { id: theirs }, body: { modelId: m.id, style: "realistic" } })).status).toBe(400);
  });

  it("needs signed consent for a real person", async () => {
    const u = await brand("own-consent");
    expect((await post({ ...base(), origin: "real_person" })).body.error).toContain("signed consent");
    const fake = new File(["not a document at all"], "release.pdf", { type: "application/pdf" });
    expect((await post({ ...base(), origin: "real_person", consent: fake })).status).toBe(400);
    const ok = await post({ ...base(), origin: "real_person", consent: pdf() });
    expect(ok.status, ok.body.error).toBe(200);
    const m = await load(ok.body.id);
    expect(m.consentRef).toMatch(/\.pdf$/);
    expect(onDisk(u, m.consentRef!)).toBe(true);
  });

  it("refuses missing rights, ages, images and files that aren't images", async () => {
    await brand("own-invalid");
    expect((await post({ ...base(), rights: null })).body.error).toContain("rights");
    expect((await post({ ...base(), ageRange: "13-17" })).body.error).toContain("adults");
    expect((await post({ ...base(), origin: "unknown" })).status).toBe(400);
    expect((await post({ ...base(), image_realistic: null })).body.error).toContain("at least one style");
    expect((await post({ ...base(), image_realistic: new File(["<script>alert(1)</script>"], "x.png", { type: "image/png" }) })).status).toBe(400);
  });

  it("adds and replaces styles, pauses, and deletes images on removal", async () => {
    const u = await brand("own-manage");
    const { body } = await post(base());
    const before = (await load(body.id)).styles[0].previewUrl!;
    expect((await post({ image_anime: image() }, body.id)).status).toBe(400); // rights not confirmed
    expect((await post({ rights: "yes", image_anime: image(), image_realistic: image() }, body.id)).status).toBe(200);
    const m = await load(body.id);
    expect(m.styles.map((s) => s.style)).toEqual(["anime", "realistic"]);
    expect(onDisk(u, before)).toBe(false);

    const campaignId = await createCampaign(u);
    const shortlist = () => call(shortlistRoute.POST, { params: { id: campaignId }, body: { modelId: m.id, style: "anime" } });
    const status = (s: string) => call(modelRoute.PATCH, { method: "PATCH", params: { id: m.id }, body: { status: s } });
    expect((await status("paused")).status).toBe(200);
    expect((await shortlist()).status).toBe(400);
    expect((await status("active")).status).toBe(200);
    expect((await shortlist()).status).toBe(200);

    const brief = await db.brief.create({ data: { campaignId, organizationId: u.orgId, title: "T", summary: "S", deliverables: [], platforms: [], niches: [], priceCents: 9000, feeBps: 1800, slots: 1, status: "open" } });
    const app = await db.application.create({ data: { briefId: brief.id, kind: "ai", modelId: m.id, style: "anime", status: "accepted", hireStatus: "funded", amountCents: 9000, feeCents: 1620 } });
    const remove = () => call(modelRoute.DELETE, { method: "DELETE", params: { id: m.id } });
    expect((await remove()).status).toBe(409);
    await db.application.update({ where: { id: app.id }, data: { status: "applied", hireStatus: null } });
    expect((await remove()).status).toBe(200);
    for (const s of m.styles) expect(onDisk(u, s.previewUrl!)).toBe(false);
    expect((await load(m.id)).status).toBe("retired");
    expect((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status).toBe("withdrawn");
    expect((await db.campaignModel.findFirstOrThrow({ where: { modelId: m.id } })).status).toBe("removed");
    expect((await remove()).status).toBe(404);
  });

  it("is read-only for viewers", async () => {
    const u = await brand("own-viewer");
    const { body } = await post(base());
    await db.organizationMember.updateMany({ where: { userId: u.userId }, data: { permissions: "viewer" } });
    expect((await post(base())).status).toBe(403);
    expect((await call(modelRoute.DELETE, { method: "DELETE", params: { id: body.id } })).status).toBe(403);
  });
});
