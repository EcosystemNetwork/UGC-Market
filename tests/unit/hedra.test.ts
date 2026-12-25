import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COST_CENTS_PER_SECOND } from "@/lib/pricing";
import { HedraProvider, finalsAvailable, getVideoProvider } from "@/lib/video/provider";

const dir = mkdtempSync(path.join(os.tmpdir(), "hedra-test-"));
const persona = path.join(dir, "persona.jpg");
const product = path.join(dir, "product.png");
for (const [out, color] of [[persona, "red"], [product, "blue"]]) execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=64x64`, "-frames:v", "1", out]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const clip = { imagePath: persona, prompt: "Hi", seconds: 6 as const, outPath: path.join(dir, "clip.mp4") };

beforeEach(() => {
  for (const k of ["VIDEO_PROVIDER", "POLLO_API_KEY", "APP_URL", "PUBLIC_MEDIA_URL"]) vi.stubEnv(k, "");
  vi.stubEnv("HEDRA_API_KEY", "id:secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("Hedra provider", () => {
  it("is used when its key is set, without a public address, at a cost the prices allow for", () => {
    expect(getVideoProvider().id).toBe("hedra:veo-31");
    expect(finalsAvailable()).toBe(true);
    expect(getVideoProvider().centsPerSecond).toBeLessThan(COST_CENTS_PER_SECOND);
    vi.stubEnv("VIDEO_PROVIDER", "pollo");
    expect(() => getVideoProvider()).toThrow(/POLLO_API_KEY/);
    vi.stubEnv("VIDEO_PROVIDER", "hedra");
    vi.stubEnv("HEDRA_API_KEY", "");
    expect(() => getVideoProvider()).toThrow(/HEDRA_API_KEY/);
  });

  it("uploads the frame, renders in fast mode, rides out hiccups without paying twice, and reports the price", async () => {
    const submits: { input: unknown; idempotency_key: string }[] = [];
    let polls = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "https://cdn.example/clip.mp4") {
        expect(init?.headers).toBeUndefined(); // the key never goes to the file host
        return new Response("MP4");
      }
      expect(init?.headers).toMatchObject({ Authorization: "Key id:secret" });
      if (url.endsWith("/v3/files")) {
        const file = (init!.body as FormData).get("file") as File;
        expect(Buffer.from(await file.arrayBuffer()).equals(readFileSync(persona))).toBe(true);
        return json({ url: "https://files.example/f?sig=1" });
      }
      if (url.endsWith("/v3/models/veo-31")) {
        submits.push(JSON.parse(init!.body as string));
        return submits.length === 1 ? json({ error: { code: "UNAVAILABLE", message: "busy" } }, 503) : json({ job_id: "job_1", status: "IN_QUEUE" }, 202);
      }
      expect(url).toBe("https://api.hedra.com/v3/jobs/job_1");
      polls++;
      if (polls === 1) return json({ error: { code: "INTERNAL", message: "oops" } }, 500);
      if (polls === 2) return json({ status: "IN_PROGRESS", outputs: [] });
      return json({ status: "COMPLETED", outputs: [{ status: "COMPLETED", url: "https://cdn.example/clip.mp4" }], cost: 0.8574, currency: "USD" });
    });
    expect(await new HedraProvider("id:secret", 1).renderClip(clip)).toBeCloseTo(85.74);
    expect(readFileSync(clip.outPath, "utf8")).toBe("MP4");
    expect(submits).toHaveLength(2);
    expect(submits[0].idempotency_key).toBe(submits[1].idempotency_key);
    expect(submits[0].input).toEqual({
      prompt: "Hi",
      start_image: { source: "url", url: "https://files.example/f?sig=1" },
      aspect_ratio: "9:16",
      duration_ms: 6000,
      resolution: "720p",
      quality: "fast",
      generate_audio: true,
    });
  });

  it("combines the presenter and a JPEG of the product", async () => {
    const types: number[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/files")) {
        types.push(new Uint8Array(await ((init!.body as FormData).get("file") as File).arrayBuffer())[0]);
        return json({ url: `https://files.example/${types.length}` });
      }
      if (url.endsWith("/models/nano-banana")) {
        expect(JSON.parse(init!.body as string).input).toMatchObject({ aspect_ratio: "9:16", resolution: "1K", images: [{ url: "https://files.example/1" }, { url: "https://files.example/2" }] });
        return json({ job_id: "j" }, 202);
      }
      return url.endsWith("/jobs/j") ? json({ status: "COMPLETED", outputs: [{ status: "COMPLETED", url: "https://cdn.example/i" }] }) : new Response("IMG");
    });
    await new HedraProvider("k", 1).composeFrame({ personaPath: persona, productPath: product, prompt: "p", outPath: path.join(dir, "frame") });
    expect(types).toEqual([0xff, 0xff]);
  });

  it("explains failures, and stops the whole render when retrying can't help", async () => {
    const replies: [string, number, RegExp, boolean][] = [
      ["UNAUTHORIZED", 401, /HEDRA_API_KEY/, true],
      ["INSUFFICIENT_BALANCE", 402, /out of funds/, true],
      ["MODERATION_FAILED", 422, /safety filter/, false],
      ["INVALID_ARGUMENT", 400, /Hedra error 400: m/, false],
    ];
    for (const [code, status, message, fatal] of replies) {
      const f = vi.fn(async () => json({ error: { code, message: "m" } }, status));
      vi.stubGlobal("fetch", f);
      const e = await new HedraProvider("k", 1).renderClip(clip).catch((e) => e);
      expect(e.message).toMatch(message);
      expect(e.fatal).toBe(fatal);
      expect(f).toHaveBeenCalledTimes(1);
    }
    vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/files") ? json({ url: "u" }) : url.includes("/models/") ? json({ job_id: "j" }) : json({ status: "FAILED", error: { message: "bad frame" } })));
    await expect(new HedraProvider("k", 1).renderClip(clip)).rejects.toThrow(/bad frame/);
  });
});
