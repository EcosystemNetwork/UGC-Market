import created from "./preset-voices.json";

/**
 * Voice presets a brand can pick when rendering a video. Each preset is one ElevenLabs voice,
 * designed once from `description` by prisma/provision-voice-presets.ts, which records its voice_id
 * and a sample in preset-voices.json. Presets without a recorded voice are not offered.
 *
 * Designed voices, not ElevenLabs' stock "default" voices: those are retired on 2026-12-31.
 */
export type VoicePresetDef = { key: string; label: string; summary: string; description: string };

export const VOICE_PRESETS: VoicePresetDef[] = [
  {
    key: "bright-bestie",
    label: "Bright bestie",
    summary: "Upbeat young woman, American",
    description: "Upbeat, warm young woman in her mid 20s with a General American accent. Friendly 'telling my best friend' energy, quick and bright, smiling as she talks.",
  },
  {
    key: "calm-expert",
    label: "Calm expert",
    summary: "Reassuring woman, 30s, American",
    description: "Calm, reassuring woman in her mid 30s with a General American accent. Clear, measured and trustworthy, like a knowledgeable friend explaining something simply.",
  },
  {
    key: "polished-brit",
    label: "Polished Brit",
    summary: "Confident woman, 30s, British",
    description: "Confident, polished woman in her early 30s with a soft London British accent. Stylish beauty-editor tone, crisp and articulate with a little warmth.",
  },
  {
    key: "gen-z-hype",
    label: "Gen Z hype",
    summary: "Energetic young woman, fast",
    description: "High-energy young woman in her early 20s with a General American accent. Fast, playful, expressive social-media delivery with lots of enthusiasm.",
  },
  {
    key: "laid-back-guy",
    label: "Laid-back guy",
    summary: "Casual young man, American",
    description: "Casual, laid-back young man in his late 20s with a General American accent. Relaxed, friendly and natural, like talking to a buddy.",
  },
  {
    key: "hype-coach",
    label: "Hype coach",
    summary: "Deep, motivating man, 30s",
    description: "Deep, powerful man in his mid 30s with a General American accent. Energetic and motivating like a fitness coach, short punchy sentences.",
  },
  {
    key: "trusted-dad",
    label: "Trusted dad",
    summary: "Warm, grounded man, 40s",
    description: "Warm, grounded man in his mid 40s with a General American accent. Friendly baritone, steady and sincere, with a light sense of humour.",
  },
  {
    key: "smooth-brit",
    label: "Smooth Brit",
    summary: "Smooth man, 30s, British",
    description: "Smooth, charming man in his 30s with a neutral British accent. Relaxed, articulate and premium-sounding, unhurried delivery.",
  },
  {
    key: "soft-asmr",
    label: "Soft ASMR",
    summary: "Gentle, close-mic whisper",
    description: "Soft, gentle young woman speaking in a quiet near-whisper, very close to the microphone. Slow, soothing and intimate ASMR delivery.",
  },
  {
    key: "wise-mentor",
    label: "Wise mentor",
    summary: "Warm, mature woman, 50s",
    description: "Warm, wise woman in her mid 50s with a General American accent. Kind, confident and grounded, like a trusted mentor.",
  },
];

/** Read by the preset's designed voice when it is created; also the preview brands hear. 100–1000 characters. */
export const PRESET_SAMPLE_TEXT =
  "Okay, stop scrolling for a second. This is the one everyone keeps asking about, so here's a quick look at what it does, how it works, and why people are talking about it.";

export type CreatedVoices = Record<string, { voiceId: string; sampleUrl?: string }>;

export type VoicePreset = VoicePresetDef & { voiceId: string; sampleUrl: string | null };

/** Presets that have a designed voice. `ids` defaults to preset-voices.json. */
export function availablePresets(ids: CreatedVoices = created as CreatedVoices): VoicePreset[] {
  return VOICE_PRESETS.flatMap((p) => {
    const v = ids[p.key];
    return v?.voiceId ? [{ ...p, voiceId: v.voiceId, sampleUrl: v.sampleUrl ?? null }] : [];
  });
}

export function findPreset(key: string, ids?: CreatedVoices): VoicePreset | null {
  return availablePresets(ids).find((p) => p.key === key) ?? null;
}
