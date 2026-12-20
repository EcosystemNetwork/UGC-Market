import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as videosRoute from "@/app/api/campaigns/[id]/videos/route";
import * as videoFile from "@/app/api/videos/[id]/route";
import * as generateRoute from "@/app/api/campaigns/[id]/generate/route";
import { as, call, createCampaign, flushJobs, generate, onboard, signUp } from "../harness";

// No network in tests: "downloading" an image renders a test pattern instead.
vi.mock("@/lib/video/fetch", () => ({
  firstUrl: (s: string) => s.split(/\s+/).find((x) => x.startsWith("https://")) ?? null,
  downloadImage: async (_url: string, dest: string) => {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=1024x1024", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", dest]);
    return true;
  },
}));

// One created preset, and an ElevenLabs stand-in that "speaks" a tone, so voiced renders run offline.
vi.mock("@/lib/voice/presets", async (orig) => {
  const real = await orig<typeof import("@/lib/voice/presets")>();
  const ids = { "hype-coach": { voiceId: "test-voice", sampleUrl: "/voices/hype-coach.mp3" } };
  return { ...real, availablePresets: () => real.availablePresets(ids), findPreset: (k: string) => real.findPreset(k, ids) };
});
const spoken: string[] = [];
vi.mock("@/lib/voice/elevenlabs", () => ({
  getVoiceEngine: () => ({
    speak: async (_voiceId: string, text: string, out: string) => {
      spoken.push(text);
      execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:a", "libmp3lame", out]);
    },
    revoice: async () => {
      throw new Error("not used offline");
    },
  }),
}));

const storage = mkdtempSync(path.join(os.tmpdir(), "ugc-video-test-"));
beforeAll(() => {
  process.env.VIDEO_STORAGE_DIR = storage;
  process.env.VIDEO_PROVIDER = "mock";
});
afterAll(() => rmSync(storage, { recursive: true, force: true }));

async function presenter(opts: { origin?: string; consentRef?: string | null } = {}) {
  return db.ugcModel.create({
    data: {
      slug: `p-${Date.now()}-${Math.random()}`,
      name: "Test Presenter",
      isCore: true,
      status: "active",
      origin: opts.origin ?? "synthetic",
      consentRef: opts.consentRef ?? null,
      bio: "Test",
      ageRange: "25-34",
      look: "short dark hair, denim jacket",
      voice: "Warm and quick.",
      languages: ["en"],
      niches: ["beauty"],
      platforms: ["TikTok"],
      tone: [],
      styles: { create: [{ style: "realistic", status: "ready", previewUrl: "https://example.com/p.jpg", assets: [] }] },
    },
  });
}

describe("finished videos", () => {
  it("renders a captioned 9:16 MP4 from a script, serves it with Range support, and counts it", async () => {
    const u = await signUp("video");
    await onboard(u);
    const id = await createCampaign(u);
    await generate(u, id);
    const m = await presenter();
    as(u);

    const start = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: m.id, style: "realistic" } });
    expect(start.status, start.text).toBe(200);

    // A text generation is not blocked by a running video render.
    const busy = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: m.id, style: "realistic" } });
    expect(busy.status).toBe(409);

    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("succeeded");

    const list = await call(videosRoute.GET, { method: "GET", params: { id } });
    const v = list.body.videos[0];
    expect(v).toMatchObject({ status: "succeeded", modelName: "Test Presenter", speaks: false, url: `/api/videos/${job.id}` });
    expect(v.seconds).toBeGreaterThan(8);
    expect(v.adapted.shots.length).toBeGreaterThan(0);

    // The render is saved to the user's generations library.
    const saved = await db.generation.findUniqueOrThrow({ where: { jobId: job.id } });
    expect(saved).toMatchObject({ userId: u.userId, kind: "video", status: "succeeded", fileUrl: `/api/videos/${job.id}`, mimeType: "video/mp4" });
    expect(saved.seconds).toBe(v.seconds);
    expect(saved.title).toContain("Test Presenter");

    const file = path.join(storage, u.orgId, `${job.id}.mp4`);
    expect(existsSync(file)).toBe(true);
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "json", file], { encoding: "utf8" }));
    expect(probe.streams).toEqual(expect.arrayContaining([expect.objectContaining({ codec_type: "video", width: 1080, height: 1920 }), expect.objectContaining({ codec_type: "audio" })]));

    const whole = await videoFile.GET(new Request("http://t/api"), { params: Promise.resolve({ id: job.id }) } as never);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    const part = await videoFile.GET(new Request("http://t/api", { headers: { range: "bytes=0-99" } }), { params: Promise.resolve({ id: job.id }) } as never);
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(100);

    // Without a video model every render is a free preview, so the plan's video quota doesn't apply.
    const again = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: m.id, style: "realistic" } });
    expect(again.status).toBe(200);
    await flushJobs();

    // A finished video doesn't block regenerating the campaign.
    const regen = await call(generateRoute.POST, { params: { id } });
    expect(regen.status).not.toBe(409);
  }, 120_000);

  it("speaks in a chosen voice preset and rejects unknown presets", async () => {
    const u = await signUp("voiced");
    await onboard(u);
    const id = await createCampaign(u);
    await generate(u, id);
    const m = await presenter();
    as(u);

    const bad = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: m.id, style: "realistic", voice: "nope" } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/voice/i);

    const start = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: m.id, style: "realistic", voice: "hype-coach" } });
    expect(start.status, start.text).toBe(200);
    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(job.errorMessage).toBeNull();

    const v = (await call(videosRoute.GET, { method: "GET", params: { id } })).body.videos[0];
    expect(v).toMatchObject({ status: "succeeded", speaks: true, voice: "Hype coach (ElevenLabs)", voiceNote: null });
    expect(spoken.length).toBe(v.adapted.shots.length);

    // The finished file carries the spoken audio, not silence.
    const file = path.join(storage, u.orgId, `${job.id}.mp4`);
    const vol = spawnSync("ffmpeg", ["-v", "info", "-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    expect(Number(/max_volume: (-?[\d.]+) dB/.exec(vol)?.[1] ?? -91)).toBeGreaterThan(-30);
  }, 120_000);

  it("is tenant-scoped and refuses real-person likenesses without consent", async () => {
    const owner = await signUp("vowner");
    await onboard(owner);
    const id = await createCampaign(owner);
    const noConsent = await presenter({ origin: "real_person" });
    as(owner);
    const res = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: noConsent.id, style: "realistic" } });
    expect(res.status).toBe(400); // no scripts yet, or no consent: either way nothing renders
    await generate(owner, id);
    as(owner);
    const res2 = await call(videosRoute.POST, { params: { id }, body: { scriptIndex: 0, modelId: noConsent.id, style: "realistic" } });
    expect(res2.status).toBe(400);
    expect(res2.body.error).toMatch(/consent/);

    const other = await signUp("vother");
    as(other);
    const list = await call(videosRoute.GET, { method: "GET", params: { id } });
    expect(list.status).toBe(404);
  }, 60_000);
});
