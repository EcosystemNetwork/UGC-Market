import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * ElevenLabs (https://elevenlabs.io/docs/api-reference): each roster creator has one designed voice.
 * - Voice design + create: give a creator a unique voice from their speech notes (prisma/provision-voices.ts).
 * - Voice changer (speech-to-speech): re-voice a generated clip's speech in the creator's voice.
 *   Timing is kept, so lip sync from the video model still matches.
 * - Text to speech: voice for the offline preview, which has no speech of its own.
 *
 * No "server-only" import: the provisioning script runs outside Next.js.
 */

const API = "https://api.elevenlabs.io/v1";
const TTS_MODEL = process.env.ELEVENLABS_TTS_MODEL || "eleven_multilingual_v2";
const STS_MODEL = process.env.ELEVENLABS_STS_MODEL || "eleven_multilingual_sts_v2";
const DESIGN_MODEL = process.env.ELEVENLABS_DESIGN_MODEL || "eleven_multilingual_ttv_v2";
const OUTPUT = "mp3_44100_128";
const TIMEOUT_MS = 120_000;

export class VoiceError extends Error {}

export type DesignedPreview = { generatedVoiceId: string; audio: Buffer; seconds: number };

export class ElevenLabs {
  constructor(private key: string) {}

  private async req(pathAndQuery: string, init: RequestInit): Promise<Response> {
    const res = await fetch(`${API}${pathAndQuery}`, {
      ...init,
      headers: { "xi-api-key": this.key, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return res;
    const body = (await res.text()).slice(0, 300);
    if (res.status === 401) throw new VoiceError("ElevenLabs rejected the API key. Check ELEVENLABS_API_KEY.");
    if (res.status === 402 || /quota|credits/i.test(body)) throw new VoiceError("ElevenLabs account is out of credits or over its plan limit.");
    if (/voice_limit|maximum amount of custom voices/i.test(body)) throw new VoiceError("ElevenLabs account has no free voice slots. Upgrade the plan or delete unused voices.");
    throw new VoiceError(`ElevenLabs error ${res.status}: ${body}`);
  }

  private async json<T>(pathAndQuery: string, body: unknown): Promise<T> {
    const res = await this.req(pathAndQuery, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as T;
  }

  /** Design voice previews from a description. The first preview is used. */
  async design(description: string, text: string): Promise<DesignedPreview> {
    const out = await this.json<{ previews: { generated_voice_id: string; audio_base_64: string; duration_secs: number }[] }>(
      `/text-to-voice/design?output_format=${OUTPUT}`,
      { voice_description: description, text, model_id: DESIGN_MODEL },
    );
    const p = out.previews?.[0];
    if (!p) throw new VoiceError("ElevenLabs returned no voice previews.");
    return { generatedVoiceId: p.generated_voice_id, audio: Buffer.from(p.audio_base_64, "base64"), seconds: p.duration_secs };
  }

  /** Save a designed preview as a permanent voice in the account. Returns its voice_id. */
  async createFromPreview(name: string, description: string, generatedVoiceId: string, labels: Record<string, string> = {}): Promise<string> {
    const v = await this.json<{ voice_id: string }>("/text-to-voice", {
      voice_name: name,
      voice_description: description,
      generated_voice_id: generatedVoiceId,
      labels,
    });
    if (!v.voice_id) throw new VoiceError("ElevenLabs created no voice.");
    return v.voice_id;
  }

  /** Speak `text` in a voice; writes an MP3. */
  async speak(voiceId: string, text: string, outPath: string) {
    const res = await this.req(`/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${OUTPUT}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: TTS_MODEL }),
    });
    await writeFile(outPath, Buffer.from(await res.arrayBuffer()));
  }

  /** Re-voice speech audio in another voice, keeping its timing; writes an MP3. */
  async revoice(voiceId: string, inPath: string, outPath: string) {
    const form = new FormData();
    form.append("audio", new Blob([new Uint8Array(await readFile(inPath))]), path.basename(inPath));
    form.append("model_id", STS_MODEL);
    form.append("remove_background_noise", "true");
    const res = await this.req(`/voice-changer/${encodeURIComponent(voiceId)}?output_format=${OUTPUT}`, { method: "POST", body: form });
    await writeFile(outPath, Buffer.from(await res.arrayBuffer()));
  }
}

/** The ElevenLabs client, or null when voices are off (no key, or VOICE_PROVIDER=off). */
export function getVoiceEngine(): ElevenLabs | null {
  const key = process.env.ELEVENLABS_API_KEY;
  if (process.env.VOICE_PROVIDER === "off" || !key) return null;
  return new ElevenLabs(key);
}
