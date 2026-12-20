import type { CampaignInput } from "./campaign-schema";

/** Size of the platform-curated roster. */
export const CORE_ROSTER_SIZE = 100;

/**
 * Styles a model can be offered in. A model is bookable in each style whose row is "ready";
 * launch does not need every style (LOAR supplies realistic, cartoon, anime and 3D animated).
 */
export const MODEL_STYLES = [
  { key: "realistic", label: "Human realistic" },
  { key: "cartoon", label: "Cartoon" },
  { key: "anime", label: "Anime" },
  { key: "3d_animated", label: "3D animated" },
  { key: "illustrated", label: "Illustrated" },
  { key: "claymation", label: "Claymation" },
  { key: "pixel_art", label: "Pixel art" },
] as const;

export type ModelStyleKey = (typeof MODEL_STYLES)[number]["key"];
export const MODEL_STYLE_KEYS: ModelStyleKey[] = MODEL_STYLES.map((s) => s.key);

export function isModelStyle(s: string): s is ModelStyleKey {
  return (MODEL_STYLE_KEYS as string[]).includes(s);
}

export function styleLabel(s: string): string {
  return MODEL_STYLES.find((x) => x.key === s)?.label ?? s;
}

export const MODEL_ORIGINS = ["synthetic", "real_person"] as const;
/** Models are always adults. */
export const MODEL_AGE_RANGES = ["18-24", "25-34", "35-44", "45-54", "55+"] as const;
export const MODEL_STATUSES = ["draft", "active", "paused", "retired"] as const;
export const BOOKING_SOURCES = ["brand_pick", "ai_recommended", "applied"] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

/** The parts of a model the roster logic needs; matches UgcModel with Json fields parsed. */
export type RosterModel = {
  id: string;
  name: string;
  isCore: boolean;
  origin: string;
  consentRef: string | null;
  status: string;
  ageRange: string;
  niches: string[];
  platforms: string[];
  tone: string[];
  languages: string[];
  styles: { style: string; status: string }[];
};

/** Styles a model is missing. A core model with any missing style is incomplete. */
export function missingStyles(model: Pick<RosterModel, "styles">): ModelStyleKey[] {
  const have = new Set(model.styles.map((s) => s.style));
  return MODEL_STYLE_KEYS.filter((k) => !have.has(k));
}

/** Problems that stop a model (optionally in one style) from being bookable. Empty array = bookable. */
export function bookabilityProblems(model: RosterModel, style?: string): string[] {
  const problems: string[] = [];
  if (model.status !== "active") problems.push(`Model is ${model.status}`);
  if (model.origin === "real_person" && !model.consentRef) problems.push("Real-person likeness has no consent on file");
  // A model can be booked in any style that is ready. Core models are meant to have every
  // style eventually; missingStyles() tracks that roster gap without blocking bookings.
  if (style) {
    if (!isModelStyle(style)) problems.push(`Unknown style "${style}"`);
    else if (model.styles.find((s) => s.style === style)?.status !== "ready") problems.push(`${styleLabel(style)} style is not ready`);
  }
  return problems;
}

const norm = (s: string) => s.trim().toLowerCase();
const STOPWORDS = new Set(["the", "and", "for", "with", "from", "that", "this", "your", "you", "our", "are", "not", "all", "any", "its", "who", "into", "once", "new"]);
// Lowercase words of 3+ letters minus filler words, with a trailing plural "s" dropped so "sneakers" matches "sneaker".
const words = (s: string) =>
  new Set(
    norm(s)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w))
      .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)),
  );

/** "25-34" → [25, 34]; "55+" → [55, 120]; anything without a number → null. */
function parseAgeRange(s: string): [number, number] | null {
  const nums = (s.match(/\d+/g) ?? []).map(Number);
  if (nums.length === 0) return null;
  if (nums.length === 1) return /\+/.test(s) ? [nums[0], 120] : [nums[0], nums[0]];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
}

function rangesOverlap(a: string, b: string): boolean {
  const x = parseAgeRange(a);
  const y = parseAgeRange(b);
  return Boolean(x && y && x[0] <= y[1] && y[0] <= x[1]);
}

/**
 * Deterministic shortlist for "AI recommends, brand approves". It scores bookable models
 * against the campaign so the LLM (or the brand) starts from a sensible slice of the roster.
 * Core models rank ahead of uploaded ones on ties.
 */
export function recommendModels(
  models: RosterModel[],
  input: CampaignInput,
  opts: { style?: ModelStyleKey; limit?: number } = {},
): { model: RosterModel; score: number; reasons: string[] }[] {
  const limit = opts.limit ?? 10;
  // Niche matching uses what is being sold and what the audience is into. Demographics
  // ("women in the US") are left out: they matched unrelated niches like "supplements for women".
  const categoryWords = words(input.product.category);
  const otherWords = new Set([...words(input.product.description), ...words(input.audience.interests)]);
  const platforms = new Set(input.config.platforms.map(norm));
  const tones = new Set(input.creative.styles.map(norm));
  const age = norm(input.audience.ageRange);

  return models
    .filter((m) => bookabilityProblems(m, opts.style).length === 0)
    .map((m) => {
      let score = 0;
      const reasons: string[] = [];
      // A niche matching the product category is worth 4; one matching only the description or interests, 2.
      const nicheLabels: string[] = [];
      for (const n of m.niches) {
        const nw = [...words(n)];
        const cat = nw.filter((w) => categoryWords.has(w));
        const other = nw.filter((w) => otherWords.has(w));
        if (!cat.length && !other.length) continue;
        score += cat.length ? 4 : 2;
        // Some imported niches are whole sentences; show just the matched words for those.
        nicheLabels.push(n.length <= 32 ? n.trim() : [...new Set([...cat, ...other])].join(" "));
      }
      if (nicheLabels.length) reasons.push(`Niche fit: ${nicheLabels.join(", ")}`);
      const platformHits = m.platforms.filter((p) => platforms.has(norm(p)));
      if (platformHits.length) {
        score += platformHits.length;
        reasons.push(`Platforms: ${platformHits.join(", ")}`);
      }
      const toneHits = m.tone.filter((t) => tones.has(norm(t)));
      if (toneHits.length) {
        score += 2 * toneHits.length;
        reasons.push(`Tone: ${toneHits.join(", ")}`);
      }
      if (age && rangesOverlap(m.ageRange, age)) {
        score += 2;
        reasons.push(`Age ${m.ageRange} overlaps the audience`);
      }
      return { model: m, score, reasons };
    })
    .sort((a, b) => b.score - a.score || Number(b.model.isCore) - Number(a.model.isCore) || a.model.name.localeCompare(b.model.name))
    .slice(0, limit);
}

/** Json columns come back as unknown; coerce to string[]. */
export function jsonStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export type RosterFilter = { q?: string; platform?: string; age?: string; tone?: string };

/** Narrow the roster. Every search word must appear in the name, bio or niches; the other filters match exactly. */
export function filterRoster<T extends { name: string; bio: string; ageRange: string; niches: string[]; platforms: string[]; tone: string[] }>(
  models: T[],
  f: RosterFilter,
): T[] {
  const terms = norm(f.q ?? "").split(/\s+/).filter(Boolean);
  const has = (list: string[], v?: string) => !v || list.some((x) => norm(x) === norm(v));
  return models.filter((m) => {
    if (!has(m.platforms, f.platform) || !has(m.tone, f.tone) || !has([m.ageRange], f.age)) return false;
    const text = norm([m.name, m.bio, ...m.niches].join(" "));
    return terms.every((t) => text.includes(t));
  });
}
