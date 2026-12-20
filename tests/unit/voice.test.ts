import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ElevenLabs, getVoiceEngine } from "@/lib/voice/elevenlabs";
import { PRESET_SAMPLE_TEXT, VOICE_PRESETS, availablePresets, findPreset } from "@/lib/voice/presets";

describe("voice presets", () => {
  it("have unique keys and design input ElevenLabs accepts", () => {
    expect(new Set(VOICE_PRESETS.map((p) => p.key)).size).toBe(VOICE_PRESETS.length);
    for (const p of VOICE_PRESETS) expect(p.description.length).toBeGreaterThan(20);
    expect(PRESET_SAMPLE_TEXT.length).toBeGreaterThanOrEqual(100);
    expect(PRESET_SAMPLE_TEXT.length).toBeLessThanOrEqual(1000);
  });

  it("offers only presets that have a created voice", () => {
    expect(availablePresets({})).toEqual([]);
    const ids = { "hype-coach": { voiceId: "v1", sampleUrl: "/voices/hype-coach.mp3" }, "calm-expert": { voiceId: "" } };
    expect(availablePresets(ids).map((p) => p.key)).toEqual(["hype-coach"]);
    expect(findPreset("hype-coach", ids)?.voiceId).toBe("v1");
    expect(findPreset("calm-expert", ids)).toBeNull();
    expect(findPreset("nope", ids)).toBeNull();
  });
});

describe("ElevenLabs client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("is off without a key or when disabled", () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    expect(getVoiceEngine()).toBeNull();
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    expect(getVoiceEngine()).not.toBeNull();
    vi.stubEnv("VOICE_PROVIDER", "off");
    expect(getVoiceEngine()).toBeNull();
  });

  it("designs, saves and uses a voice with the documented requests", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("/text-to-voice/design"))
        return Response.json({ previews: [{ generated_voice_id: "gen1", audio_base_64: Buffer.from("mp3").toString("base64"), duration_secs: 5 }], text: "t" });
      if (url.endsWith("/text-to-voice")) return Response.json({ voice_id: "voice1" });
      return new Response("audio-bytes");
    });
    const el = new ElevenLabs("secret");
    const p = await el.design("desc", "text");
    expect(p.generatedVoiceId).toBe("gen1");
    expect(p.audio.toString()).toBe("mp3");
    expect(await el.createFromPreview("UGC Mo", "desc", "gen1")).toBe("voice1");

    const dir = await mkdtemp(path.join(os.tmpdir(), "voice-test-"));
    await el.speak("voice1", "Hello there", path.join(dir, "a.mp3"));
    await writeFile(path.join(dir, "in.wav"), "wav");
    await el.revoice("voice1", path.join(dir, "in.wav"), path.join(dir, "b.mp3"));
    expect(await readFile(path.join(dir, "b.mp3"), "utf8")).toBe("audio-bytes");

    expect(calls.map((c) => c.url.replace(/\?.*/, ""))).toEqual([
      "https://api.elevenlabs.io/v1/text-to-voice/design",
      "https://api.elevenlabs.io/v1/text-to-voice",
      "https://api.elevenlabs.io/v1/text-to-speech/voice1",
      "https://api.elevenlabs.io/v1/voice-changer/voice1",
    ]);
    for (const c of calls) expect((c.init.headers as Record<string, string>)["xi-api-key"]).toBe("secret");
    expect(JSON.parse(calls[0].init.body as string)).toMatchObject({ voice_description: "desc", text: "text" });
    expect(JSON.parse(calls[1].init.body as string)).toMatchObject({ voice_name: "UGC Mo", generated_voice_id: "gen1" });
    const form = calls[3].init.body as FormData;
    expect(form.get("model_id")).toBe("eleven_multilingual_sts_v2");
    expect(form.get("audio")).toBeInstanceOf(Blob);
  });

  it("explains auth and credit failures", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 401 }));
    await expect(new ElevenLabs("bad").speak("v", "hi", "/dev/null")).rejects.toThrow(/ELEVENLABS_API_KEY/);
    vi.stubGlobal("fetch", async () => new Response('{"detail":{"status":"quota_exceeded"}}', { status: 400 }));
    await expect(new ElevenLabs("k").speak("v", "hi", "/dev/null")).rejects.toThrow(/credits/);
  });
});
