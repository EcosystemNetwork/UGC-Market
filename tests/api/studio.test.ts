import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as campaignsRoute from "@/app/api/campaigns/route";
import * as campaignRoute from "@/app/api/campaigns/[id]/route";
import * as imagesRoute from "@/app/api/campaigns/[id]/product-images/route";
import * as uploadRoute from "@/app/api/uploads/[file]/route";
import * as videosRoute from "@/app/api/campaigns/[id]/videos/route";
import { as, call, completeInput, flushJobs, onboard, signUp } from "../harness";

// No network in tests: the presenter image "download" renders a test pattern.
vi.mock("@/lib/video/fetch", () => ({
  downloadImage: async (_url: string, dest: string) => {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=1024x1024", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", dest]);
    return true;
  },
}));

const tmp = mkdtempSync(path.join(os.tmpdir(), "ugc-studio-test-"));
const png = path.join(tmp, "product.png");
beforeAll(() => {
  process.env.VIDEO_STORAGE_DIR = path.join(tmp, "videos");
  process.env.UPLOAD_STORAGE_DIR = path.join(tmp, "uploads");
  process.env.VIDEO_PROVIDER = "mock";
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=400x400", "-frames:v", "1", png]);
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** POST multipart files to the upload route, signed in as the current cookie user. */
async function upload(campaignId: string, files: { name: string; type: string; bytes: Buffer }[]) {
  const form = new FormData();
  for (const f of files) form.append("file", new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
  const res = await imagesRoute.POST(new Request("http://test.local/api", { method: "POST", body: form, headers: { "x-forwarded-for": `t-${Math.random()}` } }), {
    params: Promise.resolve({ id: campaignId }),
  } as never);
  return { status: res.status, body: (await res.json()) as { images?: string[]; error?: string } };
}

async function presenter() {
  return db.ugcModel.create({
    data: {
      slug: `studio-${Date.now()}-${Math.random()}`,
      name: "Studio Presenter",
      isCore: true,
      status: "active",
      bio: "Test",
      ageRange: "25-34",
      look: "curly hair, yellow hoodie",
      languages: ["en"],
      niches: ["beauty"],
      platforms: ["TikTok"],
      tone: [],
      styles: { create: [{ style: "realistic", status: "ready", previewUrl: "https://example.com/p.jpg", assets: [] }] },
    },
  });
}

describe("Studio: campaign → influencer → product upload → template prompt → video", () => {
  it("creates a Studio campaign, uploads a product photo, and renders a template video without a campaign package", async () => {
    const u = await signUp("studio");
    await onboard(u);
    as(u);

    // 1. Start: Studio mode lands on the Studio with the template preselected.
    const created = await call(campaignsRoute.POST, { body: { mode: "studio", videoTemplate: "unboxing" } });
    expect(created.status).toBe(200);
    const id = created.body.id as string;
    expect(created.body.next).toBe(`/campaigns/${id}/studio?template=unboxing`);
    const input = completeInput();
    await call(campaignRoute.PATCH, { method: "PATCH", params: { id }, body: { input } });

    // 2. Upload: real images are stored and listed; anything else is refused.
    const bad = await upload(id, [{ name: "x.png", type: "image/png", bytes: Buffer.from("not an image at all") }]);
    expect(bad.status).toBe(400);
    const up = await upload(id, [{ name: "product.png", type: "image/png", bytes: readFileSync(png) }]);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const ref = up.body.images!.at(-1)!;
    expect(ref).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}\.png$/);
    const file = ref.split("/").pop()!;
    expect(existsSync(path.join(tmp, "uploads", u.orgId, file))).toBe(true);

    const served = await uploadRoute.GET(new Request("http://t/api"), { params: Promise.resolve({ file }) } as never);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");

    // Another organization can't read it.
    await signUp("studio-other"); // leaves the other user signed in
    const blocked = await uploadRoute.GET(new Request("http://t/api"), { params: Promise.resolve({ file }) } as never);
    expect(blocked.status).toBe(404);
    as(u);

    // 3. Prompt: validation.
    const m = await presenter();
    const base = { modelId: m.id, style: "realistic" };
    expect((await call(videosRoute.POST, { params: { id }, body: { ...base, templateKey: "nope" } })).status).toBe(400);
    expect((await call(videosRoute.POST, { params: { id }, body: { ...base, templateKey: "freestyle", prompt: "hi" } })).status).toBe(400);
    expect((await call(videosRoute.POST, { params: { id }, body: { ...base, templateKey: "unboxing", productImage: "/api/uploads/elsewhere.png" } })).status).toBe(400);

    // 4. Render from the template + prompt. No generated scripts exist on this campaign.
    const prompt = "Make the leak-proof lid the reveal. Code GLOW10.";
    const start = await call(videosRoute.POST, { params: { id }, body: { ...base, templateKey: "unboxing", prompt, productImage: ref } });
    expect(start.status, start.text).toBe(200);
    const queued = await call(videosRoute.GET, { method: "GET", params: { id } });
    expect(queued.body.videos[0]).toMatchObject({ templateKey: "unboxing", prompt, scriptTitle: "Unboxing reveal" });

    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("succeeded");
    expect(job.inputData).toMatchObject({ templateKey: "unboxing", prompt, productImage: ref });

    const v = (await call(videosRoute.GET, { method: "GET", params: { id } })).body.videos[0];
    expect(v).toMatchObject({ status: "succeeded", templateKey: "unboxing", prompt, scriptTitle: "Unboxing reveal", modelName: "Studio Presenter" });
    expect(v.adapted.shots).toHaveLength(4);
    expect(existsSync(path.join(tmp, "videos", u.orgId, `${job.id}.mp4`))).toBe(true);

    // 5. Removing the photo deletes the stored file.
    const del = await call(imagesRoute.DELETE, { method: "DELETE", params: { id }, body: { ref } });
    expect(del.status).toBe(200);
    expect(del.body.images).not.toContain(ref);
    expect(existsSync(path.join(tmp, "uploads", u.orgId, file))).toBe(false);
  });

  it("renders a website video from its link, with no product image", async () => {
    const u = await signUp("studio-site");
    await onboard(u);
    as(u);
    const id = (await call(campaignsRoute.POST, { body: { mode: "studio" } })).body.id as string;
    const input = completeInput((d) => Object.assign(d.product, { kind: "website", name: "SplitEasy", description: "A site that splits shared bills.", images: "", website: "" }));
    const save = () => call(campaignRoute.PATCH, { method: "PATCH", params: { id }, body: { input } });
    await save();
    const m = await presenter();
    const render = (templateKey: string) => call(videosRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic", templateKey } });

    const noLink = await render("talking-head");
    expect(noLink.status).toBe(400);
    expect(noLink.body.error).toContain("website link");
    input.product.website = "https://www.spliteasy.com/";
    await save();
    expect((await render("unboxing")).status).toBe(400);

    const start = await render("talking-head");
    expect(start.status, start.text).toBe(200);
    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("succeeded");
    const file = path.join(tmp, "videos", u.orgId, `${job.id}.mp4`);
    expect(existsSync(file)).toBe(true);
    if (process.env.KEEP_FRAME) execFileSync("ffmpeg", ["-y", "-v", "error", "-sseof", "-1", "-i", file, "-frames:v", "1", process.env.KEEP_FRAME]);
  });
});
