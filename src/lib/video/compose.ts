import { z } from "zod";
import type { ProductKind } from "../campaign-schema";

/**
 * Pure helpers for turning a campaign script into video shots.
 * No I/O here, so it is unit-testable.
 */

export type ScriptScene = {
  scene: string;
  dialogue: string;
  voiceover: string;
  onScreenText: string;
  visualInstructions: string;
  productPlacement: string;
};
export type Script = { title: string; openingHook: string; scenes: ScriptScene[]; closingCta: string };

/** The script after it has been adapted for an AI presenter: one spoken line per clip. */
export const AdaptedScriptSchema = z.object({
  shots: z
    .array(
      z.object({
        line: z.string(), // exactly what the presenter says, at most ~20 words
        onScreenText: z.string(), // short headline burned in at the top; "" for none
        visual: z.string(), // setting, framing and action for the video model
        showProduct: z.boolean(), // overlay the real product image on this shot
      }),
    )
    .min(1)
    .max(16),
  cta: z.string(), // end-card call to action
  changes: z.array(z.string()), // what was changed for compliance, shown to the brand
});
export type AdaptedScript = z.infer<typeof AdaptedScriptSchema>;

/** Video model clip lengths we can ask for. */
export const CLIP_SECONDS = [4, 6, 8] as const;
export type ClipSeconds = (typeof CLIP_SECONDS)[number];

/** Highest word count a single clip may carry (8 s at a natural UGC pace). */
export const MAX_WORDS_PER_SHOT = 20;

const PLACEHOLDER = /\[[^\]]*\]/g;

export function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/** Smallest clip length that fits the line at ~2.6 words/second plus a breath. */
export function pickClipSeconds(line: string): ClipSeconds {
  const need = wordCount(line) / 2.6 + 1;
  return CLIP_SECONDS.find((s) => s >= need) ?? 8;
}

type Shot = AdaptedScript["shots"][number];

/** Finished seconds one shot takes. */
export const shotSeconds = (s: Pick<Shot, "line">) => pickClipSeconds(s.line);

/** How many shots to write for a video of this length: most lines fill 8 seconds, hooks are shorter. */
export function shotsFor(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 7.5));
}

/** Drop shots until the video fits in `seconds`. The opening hook and the closing line stay. */
export function fitShots(a: AdaptedScript, seconds: number): AdaptedScript {
  const shots = [...a.shots];
  let total = shots.reduce((sum, s) => sum + shotSeconds(s), 0);
  let dropped = 0;
  while (total > seconds && shots.length > 1) {
    const [cut] = shots.splice(shots.length > 2 ? shots.length - 2 : 1, 1);
    total -= shotSeconds(cut);
    dropped++;
  }
  return dropped ? { ...a, shots, changes: [...a.changes, `Left out ${dropped} shot${dropped === 1 ? "" : "s"} to fit the length you picked.`] } : a;
}

/** Bracketed placeholders like "[your honest experience]" left for a human creator to fill. */
export function findPlaceholders(text: string): string[] {
  return text.match(PLACEHOLDER) ?? [];
}

export function truncateWords(s: string, max: number): string {
  const w = s.trim().split(/\s+/).filter(Boolean);
  if (w.length <= max) return w.join(" ");
  return w.slice(0, max).join(" ").replace(/[,;:\s]+$/, "") + "…";
}

/** Greedy word wrap for burned-in captions. Long single words are kept whole. */
export function wrapText(text: string, width: number, maxLines = 4): string {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.trim().split(/\s+/).filter(Boolean)) {
    if (cur && (cur + " " + w).length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? cur + " " + w : w;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[.,;:!?…]*$/, "") + "…";
    return kept.join("\n");
  }
  return lines.join("\n");
}

/**
 * Offline adaptation, used when no LLM is configured. It cannot rewrite claims, so it
 * drops placeholder text, keeps lines short and tells the brand to review the result.
 */
export function mockAdapt(script: Script): AdaptedScript {
  const changes: string[] = [];
  const shots = script.scenes.slice(0, 6).map((sc, i) => {
    let line = (sc.dialogue || sc.voiceover || (i === 0 ? script.openingHook : "")).trim();
    if (findPlaceholders(line).length) {
      changes.push(`Scene ${i + 1}: removed creator placeholder ${findPlaceholders(line).join(", ")} (an AI presenter can't give personal experience).`);
      line = line.replace(PLACEHOLDER, "").replace(/\s{2,}/g, " ").replace(/\s+([.,!?])/g, "$1").trim();
    }
    if (wordCount(line) > MAX_WORDS_PER_SHOT) {
      changes.push(`Scene ${i + 1}: shortened the line to ${MAX_WORDS_PER_SHOT} words to fit one clip.`);
      line = truncateWords(line, MAX_WORDS_PER_SHOT);
    }
    return {
      line,
      onScreenText: sc.onScreenText.replace(PLACEHOLDER, "").trim(),
      visual: sc.visualInstructions,
      showProduct: Boolean(sc.productPlacement.trim()) && !/^(none|n\/a|-)$/i.test(sc.productPlacement.trim()),
    };
  });
  const usable = shots.filter((s) => s.line);
  if (script.scenes.length > 6) changes.push(`Kept the first 6 of ${script.scenes.length} scenes.`);
  changes.push("Adapted without an AI model, which can't judge claims. Review every line before you publish.");
  return { shots: usable.length ? usable : [{ line: truncateWords(script.openingHook, MAX_WORDS_PER_SHOT), onScreenText: "", visual: "", showProduct: false }], cta: script.closingCta, changes };
}

// ------------------------------------------------------------------ presenter rules

/**
 * Patterns an openly-AI presenter must never say: personal use, personal results, a life story,
 * or authority it can't have. Checked after every adaptation (Claude or offline) as a backstop.
 */
const CLAIM_RULES: { why: string; re: RegExp }[] = [
  { why: "claims personal use", re: /\b(I|I've|I have|I'd|we've|we have)\s+((\w+ly|just|also|even|been)\s+)*(us(e|ed|ing)|tr(y|ied|ying)|test(ed|ing)|switch(ed)?|swap(ped)?|start(ed)?\s+using|bought|ordered|apply|applied|tak(e|en|ing)|drink(ing)?|wear(ing)?)\b/i },
  { why: "claims personal results", re: /\b(I|I've|I'm|we)\s+((\w+ly|just|also|even)\s+)*(noticed|saw|seen|lost|gained|felt|feel|sleep|slept|look|looked)\b/i },
  { why: "claims personal results", re: /\bI\s+(didn't|did not|never|couldn't|could not)\s+(expect|think|believe|imagine)\b/i },
  { why: "claims personal results", re: /\bmy\s+(skin|hair|face|body|acne|weight|sleep|energy|results?|routine|life|kids?|son|daughter|husband|wife|partner|dog|cat|mornings?|nights?|gut|joints?|back|pain)\b/i },
  { why: "tells a personal story", re: /\bmy\s+((honest|personal|real|genuine)\s+)?(situation|story|journey|experience|struggle|problem|take|opinion|review|thoughts)\b/i },
  { why: "gives a personal endorsement", re: /\b(changed my life|game[- ]?changer for me|holy grail|obsessed|I swear by|can't live without|I (love|loved|adore|recommend)\b)/i },
  { why: "promises a result timeline", re: /\b(after|within|in)\s+(just\s+)?(\d+|one|two|three|four|five|six|seven|a few|a couple of)\s+(days?|weeks?|months?|uses?)\b/i },
  { why: "implies before/after results", re: /\bbefore\s*(and|&|\/)\s*after\b/i },
  { why: "claims authority", re: /\b(as a (doctor|dermatologist|nurse|nutritionist|trainer|mom|dad|parent))\b/i },
];
/** Claims that are only allowed when the brand's own product facts contain them. */
const FACT_RULES: { why: string; re: RegExp }[] = [
  { why: "uses a statistic not in the product facts", re: /\b\d+(\.\d+)?\s?(%|percent|x\b)/i },
  { why: "claims proof not in the product facts", re: /\b(clinically|scientifically|dermatologist|doctor)[- ](proven|tested|recommended|approved)\b/i },
  { why: "claims a ranking not in the product facts", re: /(#\s?1\b|\bnumber one\b|\bbest[- ]selling\b|\baward[- ]winning\b)/i },
];

/** Problems with one spoken line, given the product facts the brand supplied. */
export function claimIssues(line: string, facts: string): string[] {
  const out = new Set<string>();
  for (const r of CLAIM_RULES) if (r.re.test(line)) out.add(r.why);
  const f = facts.toLowerCase();
  for (const r of FACT_RULES) {
    const m = line.match(r.re);
    if (m && !f.includes(m[0].toLowerCase().trim())) out.add(r.why);
  }
  return [...out];
}

export type ProductFacts = { name: string; benefits: string; description: string };

/** Short, safe presenter lines built only from the brand's own product facts. */
function factLines(p: ProductFacts): string[] {
  const name = p.name.trim() || "this";
  const benefits = p.benefits
    .split(/[\n;•]+|,\s+(?=[a-z])/i)
    .map((b) => b.replace(/^[-*\d.)\s]+/, "").replace(/[.\s]+$/, "").trim())
    .filter((b) => b.length > 2 && b.length < 90);
  const lines = benefits.map((b, i) => (i % 2 ? `Here's the point of ${name}: ${b.charAt(0).toLowerCase()}${b.slice(1)}.` : `${name}: ${b.charAt(0).toLowerCase()}${b.slice(1)}.`));
  const desc = p.description.trim().split(/(?<=[.!?])\s+/)[0];
  if (desc && desc.length < 140) lines.push(desc);
  return lines.map((l) => truncateWords(l, MAX_WORDS_PER_SHOT));
}

/**
 * Enforce the AI-presenter rules on an adapted script. A line that breaks a rule is replaced
 * with a line built from the brand's own product facts, or dropped if there is none left.
 * Every change is listed for the brand.
 */
export function enforcePresenterRules(a: AdaptedScript, product: ProductFacts): AdaptedScript {
  const facts = [product.name, product.benefits, product.description].join("\n");
  const spare = factLines(product).filter((l) => claimIssues(l, facts).length === 0);
  const changes = [...a.changes];
  const shots: AdaptedScript["shots"] = [];
  a.shots.forEach((shot, i) => {
    let line = shot.line.replace(PLACEHOLDER, "").replace(/\s{2,}/g, " ").trim();
    const issues = claimIssues(line, facts);
    if (issues.length) {
      const next = spare.shift();
      changes.push(`Shot ${i + 1}: "${truncateWords(shot.line, 12)}" ${issues.join(", ")}, which an AI presenter can't do. ${next ? `Replaced with a line from your product facts.` : "Removed."}`);
      if (!next) return;
      line = next;
    }
    if (wordCount(line) > MAX_WORDS_PER_SHOT) line = truncateWords(line, MAX_WORDS_PER_SHOT);
    if (line) shots.push({ ...shot, line, onScreenText: claimIssues(shot.onScreenText, facts).length ? "" : shot.onScreenText });
  });
  if (!shots.length) shots.push({ line: truncateWords(`Meet ${product.name.trim() || "this"}.`, MAX_WORDS_PER_SHOT), onScreenText: "", visual: "", showProduct: true });
  const cta = claimIssues(a.cta, facts).length ? "Learn more at the link" : a.cta;
  if (cta !== a.cta) changes.push("End card: replaced a call to action that made a claim.");
  return { shots, cta, changes };
}

export const ADAPT_SYSTEM = `You adapt UGC ad scripts so an openly AI-generated presenter can deliver them. Rules:
- The presenter is an AI character, not a customer. It must never claim personal use, personal results, feelings about using the product, or a life story ("I've been using this", "my skin cleared up", "changed my life"). Rewrite such lines as presenter framing ("Here's what it does", "People reach for this when…").
- Never invent a testimonial, statistic, review, award or result. Only state product facts given in the brief. Drop any claim marked as a risk.
- Remove every bracketed placeholder by rewriting the line, not by guessing what a creator would say.
- Write the number of shots asked for under Length, splitting or merging scenes to get there. Each line is natural spoken English (or the campaign language) of at most ${MAX_WORDS_PER_SHOT} words.
- Unless told otherwise, the first shot opens with the hook and the last shot leads into the call to action.
- onScreenText is a short headline (max 6 words) or "".
- visual describes setting, framing and action only, filmable by a single presenter on a phone. No other people, no readable brand text.
- showProduct is true where the product should appear on screen.
- cta is the end-card call to action, max 8 words.
- changes lists every substantive change you made and why, in plain language.`;

type PromptArgs = {
  look: string;
  voice: string | null;
  style: string;
  styleLabel: string;
  line: string;
  visual: string;
  showProduct: boolean;
  productName: string;
  /** The first frame already shows the presenter holding the real product. */
  productInFrame?: boolean;
  /** Apps and websites have nothing to hold up. Default: a physical product. */
  kind?: ProductKind;
};

/** Prompt for the still that puts the real product in the presenter's hands (image 1: presenter, image 2: product). */
export function buildProductFramePrompt(a: { style: string; styleLabel: string; productName: string; setting: string }): string {
  const look =
    a.style === "realistic"
      ? "an authentic vertical 9:16 phone selfie photo, natural light"
      : `a vertical 9:16 image in the same ${a.styleLabel.toLowerCase()} style as image 1`;
  return [
    `Create ${look} of the person from image 1 holding the product from image 2 (${a.productName || "the product"}) at chest height, label facing the camera, looking into the camera.`,
    "Keep the person's face, hair, skin tone, body and outfit exactly as in image 1.",
    "Keep the product's shape, colors, packaging and label exactly as in image 2. Do not invent, translate or change any text on it.",
    a.setting ? `Setting: ${a.setting}.` : "",
    "Only one person. No captions, watermarks or extra text.",
  ].filter(Boolean).join(" ");
}

/** Pollo rejects longer video prompts. */
export const MAX_CLIP_PROMPT = 2000;

/** Shorten text to at most `max` characters, ending on a whole word. */
function clip(text: string, max: number) {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max)).replace(/\s+\S*$/, "");
}

/** Prompt for one image-to-video clip. The image already shows the presenter. */
export function buildClipPrompt(a: PromptArgs): string {
  const medium =
    a.style === "realistic"
      ? "Authentic vertical UGC selfie video shot on a phone, natural light, handheld, slight camera movement."
      : `Vertical social video, fully animated in ${a.styleLabel.toLowerCase()} style, consistent with the reference image.`;
  const product = !a.showProduct
    ? ""
    : a.kind && a.kind !== "product"
      ? `The presenter is talking about ${a.productName || `the ${a.kind}`}, ${a.kind === "app" ? "an app" : "a website"}. They hold a phone with its screen facing away from the camera. Never show a screen, interface or logo, and no packaging or other product.`
      : a.productInFrame
        ? `The presenter is holding the ${a.productName || "product"} shown in the first frame. Keep it exactly as it appears there: same shape, colors, packaging and label. Do not add, change or animate any text on it.`
        : `The presenter holds up a ${a.productName || "product"} toward the camera. Keep packaging free of readable text and logos.`;
  const voice = a.voice ? `Voice and delivery: ${a.voice.split("Catchphrases:")[0].trim()}` : "";
  const build = (look: string, voice: string, visual: string) => [
    medium,
    `The presenter (${look}) looks into the camera and says, clearly and in sync: "${a.line.replace(/"/g, "'")}"`,
    voice,
    visual ? `Scene: ${visual}` : "",
    product,
    "Single presenter only. No subtitles, captions, on-screen text, watermarks or music. Clean speech audio.",
  ]
    .filter(Boolean)
    .join("\n");
  // Over the limit, trim descriptions the first frame already shows. The spoken line and the rules always stay.
  let [look, v, visual] = [a.look, voice, a.visual];
  const over = () => Math.max(0, build(look, v, visual).length - MAX_CLIP_PROMPT);
  look = clip(look, Math.max(200, look.length - over()));
  v = clip(v, Math.max(150, v.length - over()));
  visual = clip(visual, visual.length - over());
  return build(look, v, visual);
}
