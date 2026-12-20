/**
 * Imports the core roster from the LOAR "UGC AI Agency" universe (loar.fun).
 * Each LOAR `person` becomes a core UgcModel. Its LOAR images become ready styles
 * (realistic, and cartoon / anime / 3D animated where LOAR has them); the rest stay pending.
 *
 * Ranks: a model already imported keeps its rank. A new one takes the lowest rank held
 * by an untouched placeholder from seed-core-models.ts (or a free rank).
 * Re-running updates the imported models from LOAR. Placeholders not replaced are left alone.
 *
 * Env: LOAR_API_KEY (required), LOAR_SERVER_URL (default https://api.loar.fun),
 *      LOAR_UGC_UNIVERSE_ID (default the UGC AI Agency universe).
 * Run: npx tsx prisma/import-loar-roster.ts
 */
import { PrismaClient } from "@prisma/client";
import { CORE_ROSTER_SIZE, MODEL_STYLE_KEYS } from "../src/lib/models";
import { CREATIVE_STYLES, PLATFORMS } from "../src/lib/campaign-schema";

const DEFAULT_UNIVERSE = "fun_708279e6-ee99-44f3-971b-ddfceb6ad8db";

type LoarEntity = {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  portraitUrl: string | null;
  fields: Record<string, string | undefined>;
  assets?: { references?: { character?: string[]; outfit?: string[]; style?: string[] }; voiceSampleUrl?: string | null };
};

const db = new PrismaClient();

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const list = (s: string | undefined) => (s ?? "").split(/,|\||·|\//).map((x) => x.trim()).filter(Boolean);

function ageRange(age: string | undefined): string {
  const n = Number.parseInt(age ?? "", 10);
  if (!Number.isFinite(n)) return "25-34";
  if (n < 25) return "18-24";
  if (n < 35) return "25-34";
  if (n < 45) return "35-44";
  if (n < 55) return "45-54";
  return "55+";
}

/** Maps LOAR platform text ("YouTube long-form", "Facebook Reels") onto our PLATFORMS. */
function platforms(text: string | undefined): string[] {
  const out = new Set<string>();
  for (const raw of list(text)) {
    const p = raw.toLowerCase();
    if (p.includes("tiktok")) out.add("TikTok");
    else if (p.includes("instagram")) out.add("Instagram Reels");
    else if (p.includes("shorts")) out.add("YouTube Shorts");
    else if (p.includes("youtube")) out.add("YouTube");
    else if (p.includes("facebook")) out.add("Facebook");
    else if (p.includes("pinterest")) out.add("Pinterest");
    else if (p.includes("linkedin")) out.add("LinkedIn");
    else if (p === "x" || p.includes("twitter")) out.add("X");
  }
  return PLATFORMS.filter((p) => out.has(p));
}

/** Picks tones from personality/format text; falls back to the two most common UGC tones. */
function tones(f: LoarEntity["fields"]): string[] {
  const text = `${f.personality ?? ""} ${f.contentFormats ?? ""} ${f.speechStyle ?? ""}`.toLowerCase();
  const hits: Record<(typeof CREATIVE_STYLES)[number], string[]> = {
    Professional: ["professional", "expert", "precise", "credible"],
    Casual: ["casual", "chill", "relaxed", "laid-back", "warm"],
    Entertaining: ["funny", "humor", "playful", "hype", "energetic", "witty"],
    Educational: ["explain", "tutorial", "teach", "how-to", "breakdown", "tips"],
    "Authentic testimonial": ["honest", "review", "testimonial", "real talk", "genuine"],
    "Cinematic product presentation": ["cinematic", "aesthetic", "asmr"],
    Lifestyle: ["lifestyle", "grwm", "day in", "routine", "family"],
    "Direct-response advertising": ["hook", "deal", "cta", "save"],
    "Trend-inspired concepts": ["trend", "gen-z", "viral"],
  };
  const out = CREATIVE_STYLES.filter((s) => hits[s].some((w) => text.includes(w)));
  return out.length ? out.slice(0, 4) : ["Casual", "Authentic testimonial"];
}

type StyleImage = { preview: string; assets: { kind: string; url: string }[] };

/**
 * Reads per-style images from a LOAR entity. Models with a `slotMapping` field store
 * references.character = [real, cartoon, anime] portraits, references.outfit = the matching
 * character sheets, and references.style = [3D portrait, 3D character sheet].
 * Older models only have a realistic portrait (+ sheets).
 */
function styleImages(e: LoarEntity): Partial<Record<(typeof MODEL_STYLE_KEYS)[number], StyleImage>> {
  const r = e.assets?.references ?? {};
  const ch = r.character ?? [];
  const out = r.outfit ?? [];
  const sheet = (url: string | undefined) => (url ? [{ kind: "character_sheet", url }] : []);
  const result: Partial<Record<(typeof MODEL_STYLE_KEYS)[number], StyleImage>> = {};
  const real = e.portraitUrl || ch[0];
  if (!e.fields.slotMapping) {
    if (real) {
      result.realistic = {
        preview: real,
        assets: [
          ...ch.map((url) => ({ kind: "reference_sheet", url })),
          ...out.map((url) => ({ kind: "outfit", url })),
        ],
      };
    }
    return result;
  }
  if (real) result.realistic = { preview: real, assets: [{ kind: "portrait", url: real }, ...sheet(out[0])] };
  if (ch[1]) result.cartoon = { preview: ch[1], assets: [{ kind: "portrait", url: ch[1] }, ...sheet(out[1])] };
  if (ch[2]) result.anime = { preview: ch[2], assets: [{ kind: "portrait", url: ch[2] }, ...sheet(out[2])] };
  const s3d = r.style ?? [];
  if (s3d[0]) result["3d_animated"] = { preview: s3d[0], assets: [{ kind: "portrait", url: s3d[0] }, ...sheet(s3d[1])] };
  return result;
}

async function fetchManifest(): Promise<LoarEntity[]> {
  const key = process.env.LOAR_API_KEY;
  if (!key) throw new Error("Set LOAR_API_KEY (see .env.example).");
  const base = (process.env.LOAR_SERVER_URL || "https://api.loar.fun").replace(/\/$/, "");
  const universe = process.env.LOAR_UGC_UNIVERSE_ID || DEFAULT_UNIVERSE;
  const res = await fetch(`${base}/v1/universes/${encodeURIComponent(universe)}/manifest?kinds=person`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`LOAR manifest failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const body = (await res.json()) as { entities: LoarEntity[]; truncated?: boolean };
  if (body.truncated) console.warn("LOAR says the manifest was truncated; some models may be missing.");
  return body.entities.filter((e) => e.kind === "person");
}

async function nextRank(): Promise<number> {
  const core = await db.ugcModel.findMany({ where: { isCore: true }, select: { coreRank: true, slug: true } });
  const taken = new Map(core.map((m) => [m.coreRank, m.slug]));
  for (let r = 1; r <= CORE_ROSTER_SIZE; r++) {
    const slug = taken.get(r);
    if (!slug || slug.startsWith("core-")) return r; // free, or an untouched placeholder
  }
  throw new Error(`Core roster is full (${CORE_ROSTER_SIZE}).`);
}

async function main() {
  const people = await fetchManifest();
  console.log(`LOAR returned ${people.length} models.`);

  for (const e of people) {
    const f = e.fields;
    const slug = slugify(e.name.replace(/"[^"]*"/g, " ")) || slugify(e.id);
    const data = {
      name: e.name,
      isCore: true,
      // LOAR marks AI characters as fictional. Anyone unmarked is treated as a real likeness,
      // which can't be booked until consentRef is set.
      origin: /fictional/i.test(`${f.ancestry ?? ""} ${f.aiDisclosure ?? ""}`) ? "synthetic" : "real_person",
      status: "active",
      bio: e.description ?? f.backstory ?? "",
      ageRange: ageRange(f.age),
      look: f.consistencyPrompt || f.appearance || "",
      voice: f.speechStyle ?? null,
      languages: ["English"],
      niches: list(f.brandCategories || f.niche?.replace(/&/g, ",")).slice(0, 6),
      platforms: platforms(f.platforms),
      tone: tones(f),
    };

    const existing = await db.ugcModel.findUnique({ where: { slug } });
    let modelId: string;
    if (existing) {
      modelId = (await db.ugcModel.update({ where: { slug }, data })).id;
    } else {
      const rank = await nextRank();
      const placeholder = await db.ugcModel.findUnique({ where: { coreRank: rank } });
      if (placeholder) {
        await db.ugcModelStyle.deleteMany({ where: { modelId: placeholder.id } });
        modelId = (await db.ugcModel.update({ where: { id: placeholder.id }, data: { ...data, slug } })).id;
      } else {
        modelId = (await db.ugcModel.create({ data: { ...data, slug, coreRank: rank } })).id;
      }
    }

    const styles = styleImages(e);
    const loarRef = { kind: "loar_entity", url: `loar:${e.id}` };
    const voice = e.assets?.voiceSampleUrl ? [{ kind: "voice_sample", url: e.assets.voiceSampleUrl }] : [];
    for (const style of MODEL_STYLE_KEYS) {
      const img = styles[style];
      const fields = img
        ? { status: "ready", previewUrl: img.preview, assets: [...img.assets, ...voice, loarRef] }
        : { status: "pending", previewUrl: null, assets: [] };
      await db.ugcModelStyle.upsert({
        where: { modelId_style: { modelId, style } },
        create: { modelId, style, ...fields },
        // Keep styles generated here; only refresh the ones LOAR supplies.
        update: img ? fields : {},
      });
    }
    const rank = (await db.ugcModel.findUnique({ where: { id: modelId }, select: { coreRank: true } }))?.coreRank;
    console.log(`#${rank} ${e.name} (${slug})`);
  }

  const imported = await db.ugcModel.count({ where: { isCore: true, NOT: { slug: { startsWith: "core-" } } } });
  console.log(`Core roster: ${imported} real models of ${CORE_ROSTER_SIZE}; ${CORE_ROSTER_SIZE - imported} slots still placeholders or free.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
