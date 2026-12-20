import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as frameRoute from "@/app/api/render-frames/[name]/route";
import { MAX_CLIP_PROMPT, buildClipPrompt } from "@/lib/video/compose";
import { PolloProvider, finalsAvailable, getVideoProvider } from "@/lib/video/provider";

const dir = mkdtempSync(path.join(os.tmpdir(), "pollo-test-"));
const frames = path.join(dir, "frames");
const persona = path.join(dir, "persona.jpg");
const product = path.join(dir, "product.png");
const image = (out: string, color: string) => execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}`, "-frames:v", "1", out]);
image(persona, "red:s=64x64");
image(product, "blue@0.5:s=64x64,format=rgba");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const served = (url: string) => frameRoute.GET(new Request(url), { params: Promise.resolve({ name: url.split("/").pop()! }) } as never);

beforeEach(() => {
  vi.stubEnv("VIDEO_PROVIDER", "");
  vi.stubEnv("FAL_KEY", "");
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("POLLO_API_KEY", "test-key");
  vi.stubEnv("PUBLIC_MEDIA_URL", "https://ugc.example");
  vi.stubEnv("FRAME_STORAGE_DIR", frames);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("Pollo provider", () => {
  it("is the default with a key, ignores FAL_KEY, and refuses finals without a public address", () => {
    expect(getVideoProvider().id).toBe("pollo:google/veo-3-1-fast");
    vi.stubEnv("PUBLIC_MEDIA_URL", "http://localhost:3000");
    expect(() => getVideoProvider()).toThrow(/PUBLIC_MEDIA_URL/);
    expect(finalsAvailable()).toBe(false);
    vi.stubEnv("POLLO_API_KEY", "");
    vi.stubEnv("FAL_KEY", "x");
    expect(getVideoProvider().id).toBe("offline-preview");
  });

  it("submits a clip, survives a status hiccup, saves it, reports the price and takes the frame down", async () => {
    let frameUrl = "";
    let polls = 0;
    const submits: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        submits.push({ url, init });
        frameUrl = JSON.parse(init.body as string).input.image;
        const r = await served(frameUrl);
        expect(r.status).toBe(200);
        expect(Buffer.from(await r.arrayBuffer()).equals(readFileSync(persona))).toBe(true);
        return json({ taskId: "t1", status: "waiting" });
      }
      if (url.endsWith("/t1/status")) {
        polls++;
        if (polls === 1) return json({ errorCode: "INTERNAL", message: "oops" }, 500);
        if (polls === 2) return json({ costUsd: 0.9, generations: [{ status: "processing", url: null }] });
        return json({ costUsd: 0.9, generations: [{ status: "succeed", url: "https://cdn.example/clip.mp4" }] });
      }
      return new Response("MP4");
    });
    const outPath = path.join(dir, "clip.mp4");
    const cents = await new PolloProvider("k", 1).renderClip({ imagePath: persona, prompt: "Hi", seconds: 6, outPath });

    expect(cents).toBeCloseTo(90);
    expect(readFileSync(outPath, "utf8")).toBe("MP4");
    expect(submits).toHaveLength(1);
    expect(submits[0].url).toBe("https://pollo.ai/api/platform/v1/generation/google/veo-3-1-fast/video");
    expect(submits[0].init.headers).toMatchObject({ "x-api-key": "k" });
    expect(JSON.parse(submits[0].init.body as string).input).toEqual({ prompt: "Hi", image: frameUrl, aspectRatio: "9:16", duration: 6, resolution: "720p", generateAudio: true });
    expect((await served(frameUrl)).status).toBe(404);
    expect(readdirSync(frames)).toEqual([]);
  });

  it("sends the presenter and a JPEG product to the image model", async () => {
    let types: number[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        expect(url).toMatch(/google\/nano-banana\/image$/);
        const { images } = JSON.parse(init.body as string).input as { images: string[] };
        types = await Promise.all(images.map(async (u) => new Uint8Array(await (await served(u)).arrayBuffer())[0]));
        return json({ taskId: "t2", status: "waiting" });
      }
      return url.endsWith("/status") ? json({ generations: [{ status: "succeed", url: "https://cdn.example/f.png" }] }) : new Response("IMG");
    });
    const outPath = path.join(dir, "frame");
    await new PolloProvider("k", 1).composeFrame({ personaPath: persona, productPath: product, prompt: "p", outPath });
    expect(types).toEqual([0xff, 0xff]);
    expect(existsSync(outPath)).toBe(true);
    expect(readdirSync(frames)).toEqual([]);
  });

  it("explains failures and never resubmits", async () => {
    const clip = { imagePath: persona, prompt: "Hi", seconds: 4 as const, outPath: path.join(dir, "x.mp4") };
    const replies: [unknown, number, RegExp][] = [
      [{ errorCode: "CREDENTIAL_INVALID", message: "m" }, 401, /POLLO_API_KEY/],
      [{ errorCode: "CREDITS_INSUFFICIENT", message: "m" }, 403, /out of credits/],
      [{ errorCode: "INTERNAL", message: "m" }, 500, /Pollo error 500/],
    ];
    for (const [body, status, want] of replies) {
      const f = vi.fn(async () => json(body, status));
      vi.stubGlobal("fetch", f);
      await expect(new PolloProvider("k", 1).renderClip(clip)).rejects.toThrow(want);
      expect(f).toHaveBeenCalledTimes(1);
    }
    expect(readdirSync(frames)).toEqual([]);
  });

  it("only serves valid frame names", async () => {
    expect((await served("https://ugc.example/api/render-frames/..%2f..%2f.env")).status).toBe(404);
    expect((await served(`https://ugc.example/api/render-frames/${"a".repeat(64)}.jpg`)).status).toBe(404);
  });

  it("keeps clip prompts within the limit without losing the line or the rules", () => {
    const args = { look: "look ".repeat(300), voice: "warm ".repeat(200), style: "realistic", styleLabel: "Realistic", line: "Here is how it works.", visual: "kitchen ".repeat(150), showProduct: true, productName: "Timer" };
    const p = buildClipPrompt(args);
    expect(p.length).toBeLessThanOrEqual(MAX_CLIP_PROMPT);
    expect(p).toContain("Here is how it works.");
    expect(p).toContain("No subtitles");
    expect(buildClipPrompt({ ...args, look: "short hair", voice: "warm", visual: "kitchen" })).toContain("Scene: kitchen");
  });
});
