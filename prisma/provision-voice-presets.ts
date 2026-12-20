/**
 * Creates the ElevenLabs voices behind the voice presets (src/lib/voice/presets.ts).
 * For each preset without a voice: design it from its description, save it to the ElevenLabs account,
 * write a sample to public/voices/<key>.mp3 and record the voice_id in src/lib/voice/preset-voices.json.
 * Re-running skips presets that already have a voice. Uses ElevenLabs credits and one custom-voice slot per preset.
 *
 * Env: ELEVENLABS_API_KEY (required).
 * Run:  npx tsx prisma/provision-voice-presets.ts [--dry-run] [--only <key>] [--redo]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ElevenLabs } from "../src/lib/voice/elevenlabs";
import { PRESET_SAMPLE_TEXT, VOICE_PRESETS, type CreatedVoices } from "../src/lib/voice/presets";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const redo = args.includes("--redo");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;

const idsFile = path.join(process.cwd(), "src", "lib", "voice", "preset-voices.json");
const sampleDir = path.join(process.cwd(), "public", "voices");

async function main() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key && !dryRun) throw new Error("Set ELEVENLABS_API_KEY (or pass --dry-run).");
  const el = new ElevenLabs(key ?? "");
  const ids = JSON.parse(await readFile(idsFile, "utf8")) as CreatedVoices;
  await mkdir(sampleDir, { recursive: true });

  const todo = VOICE_PRESETS.filter((p) => (!only || p.key === only) && (redo || !ids[p.key]?.voiceId));
  console.log(`${todo.length} preset voice(s) to create${dryRun ? " (dry run)" : ""}.`);
  for (const p of todo) {
    if (dryRun) {
      console.log(`- ${p.key}: ${p.description}`);
      continue;
    }
    try {
      const preview = await el.design(p.description, PRESET_SAMPLE_TEXT);
      const voiceId = await el.createFromPreview(`UGC preset: ${p.label}`, p.description, preview.generatedVoiceId, { app: "ugc-market", preset: p.key });
      await writeFile(path.join(sampleDir, `${p.key}.mp3`), preview.audio);
      ids[p.key] = { voiceId, sampleUrl: `/voices/${p.key}.mp3` };
      // Save after each voice so a failure part-way keeps what was created.
      await writeFile(idsFile, JSON.stringify(ids, null, 2) + "\n");
      console.log(`✓ ${p.label} → ${voiceId}`);
    } catch (e) {
      console.error(`✗ ${p.label}: ${(e as Error).message}`);
      if (/credits|voice slots|API key/.test((e as Error).message)) break;
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
