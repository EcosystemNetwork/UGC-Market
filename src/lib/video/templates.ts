import { isDigital, type ProductKind } from "../campaign-schema";
import type { AdaptedScript } from "./compose";

/**
 * UGC video templates: proven short-form formats a brand picks before prompting.
 * Each template is a shot structure the script writer follows; the brand's prompt fills it in.
 *
 * Every template must work for an openly-AI presenter (FTC 16 CFR 465): the presenter
 * presents the product and never claims personal use, results or a life story. So there is
 * no "before/after", "my honest review" or "founder story" format here.
 *
 * Pure data + pure functions: safe to import from client components.
 */

export const TEMPLATE_CATEGORIES = ["Hooks", "Reviews", "Demos", "Lifestyle", "Trends"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export type TemplateBeat = {
  /** What this shot does, for the script writer. */
  beat: string;
  /** Offline line. Placeholders: {product} {benefit} {problem} {audience} {cta}. */
  sample: string;
  /** Offline on-screen headline (same placeholders), "" for none. */
  text: string;
  /** Show the product image on this shot. */
  product: boolean;
  /** Offline visual direction. */
  visual: string;
  /** Offline line for an app or website, where `sample` only suits a physical product. */
  digitalSample?: string;
};

export type VideoTemplate = {
  key: string;
  name: string;
  category: TemplateCategory;
  tagline: string;
  /** Typical finished length, for the card. */
  length: string;
  /** Default setting the presenter is filmed in. */
  setting: string;
  beats: TemplateBeat[];
  /** Placeholder for the prompt box. */
  promptHint: string;
  /** A ready-to-use example prompt. */
  example: string;
  /** Tailwind gradient shown while a render from this template is queued. */
  tint: string;
  /** Needs an object to open, touch or wrap, so it isn't offered for apps and websites. */
  physicalOnly?: boolean;
};

export const FREESTYLE_KEY = "freestyle";

export const VIDEO_TEMPLATES: VideoTemplate[] = [
  {
    key: FREESTYLE_KEY,
    name: "Custom prompt",
    category: "Hooks",
    tagline: "Describe the video yourself. No fixed structure.",
    length: "15–40s",
    setting: "a bright, tidy room at home",
    beats: [
      { beat: "Hook that stops the scroll", sample: "Stop scrolling if you've been looking for {product}.", text: "Wait for it", product: false, visual: "Close selfie framing, leaning into the camera." },
      { beat: "What the product is and the main benefit", sample: "This is {product}: {benefit}.", text: "{product}", product: true, visual: "Holds the product up beside their face." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Smiles and points down toward the caption." },
    ],
    promptHint: "Describe the video: the angle, the key message, the mood, what must be shown, any offer code…",
    example: "Upbeat 20-second ad for busy parents. Lead with how fast it is, show the product twice, end on the 15% off code FIRST15.",
    tint: "from-zinc-700 to-zinc-950",
  },
  {
    key: "talking-head",
    name: "Talking-head pitch",
    category: "Hooks",
    tagline: "Straight to camera: hook, problem, product, CTA.",
    length: "20–30s",
    setting: "a cosy living room with soft window light",
    beats: [
      { beat: "Scroll-stopping hook naming the audience's problem", sample: "If {problem}, you need to see this.", text: "Real talk", product: false, visual: "Tight selfie framing, direct eye contact." },
      { beat: "Agitate the problem in one line", sample: "Most fixes are slow, messy or just don't stick.", text: "", product: false, visual: "Shakes head slightly, relaxed and conversational." },
      { beat: "Introduce the product and what it does", sample: "{product} is built for exactly that: {benefit}.", text: "Meet {product}", product: true, visual: "Brings the product into frame at chest height." },
      { beat: "Lead into the call to action", sample: "{cta}", text: "", product: true, visual: "Taps the product and nods to the camera." },
    ],
    promptHint: "Which problem should it open on, and which benefit matters most?",
    example: "Open on how hard it is to drink enough water at work. Main benefit: the bottle tracks intake. Friendly, confident tone.",
    tint: "from-orange-500 to-rose-600",
  },
  {
    key: "unboxing",
    physicalOnly: true,
    name: "Unboxing reveal",
    category: "Reviews",
    tagline: "Tease the box, open it, first look, standout feature.",
    length: "20–35s",
    setting: "a clean desk with natural light",
    beats: [
      { beat: "Tease what's in the box", sample: "Okay, let's open the {product} box.", text: "Unboxing", product: false, visual: "Holds a plain shipping box up to the camera." },
      { beat: "Opening moment and what comes inside", sample: "Here's everything that comes in the box.", text: "What's inside", product: true, visual: "Lifts the product out of the box, slowly turning it." },
      { beat: "The standout feature, as a product fact", sample: "The big one: {benefit}.", text: "The standout", product: true, visual: "Close-up of the product held near the lens." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Sets the product down and smiles at the camera." },
    ],
    promptHint: "What's in the box, and which feature should be the reveal moment?",
    example: "Unbox the starter kit: bottle, 3 refills and the travel case. Make the leak-proof lid the reveal.",
    tint: "from-amber-400 to-orange-600",
  },
  {
    key: "three-reasons",
    name: "3 reasons why",
    category: "Hooks",
    tagline: "Numbered list format. Fast, skimmable, high retention.",
    length: "25–35s",
    setting: "a modern kitchen counter",
    beats: [
      { beat: "Hook promising three reasons", sample: "Three reasons {audience} are picking up {product}.", text: "3 reasons", product: true, visual: "Holds up three fingers, product in the other hand." },
      { beat: "Reason one (a product fact)", sample: "One: {benefit}.", text: "#1", product: false, visual: "Counts one on their fingers." },
      { beat: "Reason two (a product fact)", sample: "Two: it fits into the routine you already have.", text: "#2", product: true, visual: "Shows the product from another angle." },
      { beat: "Reason three (a product fact)", sample: "Three: it's simple to start with.", text: "#3", product: false, visual: "Counts three, smiling." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Points down at the caption." },
    ],
    promptHint: "Give the three reasons, or let the AI pick them from the product facts.",
    example: "Reasons: 20 g protein per scoop, no added sugar, mixes without clumping.",
    tint: "from-sky-500 to-indigo-600",
  },
  {
    key: "pov",
    name: "POV",
    category: "Trends",
    tagline: "\"POV: you finally found…\" relatable scene on screen.",
    length: "15–20s",
    setting: "a bedroom with warm evening light",
    beats: [
      { beat: "On-screen POV setup; spoken line reacts to the situation", sample: "When {problem}… there's a better way.", text: "POV: you found {product}", product: false, visual: "Exaggerated relatable reaction, looking off camera then back." },
      { beat: "The product as the answer", sample: "{product}. {benefit}.", text: "", product: true, visual: "Reveals the product from behind their back." },
      { beat: "Quick call to action", sample: "{cta}", text: "", product: true, visual: "Winks at the camera." },
    ],
    promptHint: "What's the relatable situation for the POV line?",
    example: "POV: it's 3pm and your energy just crashed. Playful, a little dramatic.",
    tint: "from-fuchsia-500 to-purple-700",
  },
  {
    key: "problem-solution",
    name: "Problem → solution",
    category: "Demos",
    tagline: "Show the pain, then the product solving it.",
    length: "20–30s",
    setting: "a home bathroom with bright light",
    beats: [
      { beat: "Name the problem with visible frustration", sample: "{problem}? Same story for a lot of people.", text: "The problem", product: false, visual: "Frustrated expression, gesturing at the problem." },
      { beat: "Turn: introduce the product", sample: "So here's what {product} does differently.", text: "The fix", product: true, visual: "Picks up the product, mood lifts." },
      { beat: "How it solves it (product facts only)", sample: "{benefit}.", text: "", product: true, visual: "Demonstrates using the product." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Relaxed smile to camera." },
    ],
    promptHint: "Which problem, and how exactly does the product solve it?",
    example: "Problem: tangled charging cables on the nightstand. Solution: one pad charges phone, watch and earbuds.",
    tint: "from-emerald-500 to-teal-700",
  },
  {
    key: "how-to",
    name: "How to use it",
    category: "Demos",
    tagline: "Step-by-step demo in three quick steps.",
    length: "25–40s",
    setting: "a kitchen counter, product within reach",
    beats: [
      { beat: "Hook: how to use the product in N steps", sample: "Here's how to use {product} in three steps.", text: "How to use it", product: true, visual: "Product on the counter in front of them." },
      { beat: "Step one", sample: "Step one: start with a small amount.", digitalSample: "Step one: open {product}.", text: "Step 1", product: true, visual: "Demonstrates the first step with the product." },
      { beat: "Step two", sample: "Step two: work it in evenly.", digitalSample: "Step two: find what you came for.", text: "Step 2", product: false, visual: "Demonstrates the second step." },
      { beat: "Step three and what the product is designed to do", sample: "Step three: that's it. {benefit}.", text: "Step 3", product: true, visual: "Shows the finished step." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Holds the product up to the camera." },
    ],
    promptHint: "List the steps of using it, in order.",
    example: "1. Add one scoop to 300 ml of cold water. 2. Shake for 10 seconds. 3. Drink within 30 minutes of training.",
    tint: "from-lime-500 to-green-700",
  },
  {
    key: "grwm",
    name: "Get ready with me",
    category: "Lifestyle",
    tagline: "Routine walk-through with the product as one step.",
    length: "30–40s",
    setting: "a vanity mirror with soft ring light",
    beats: [
      { beat: "GRWM opener, framed as walking through a routine (not personal use)", sample: "Get ready with me: here's a quick routine featuring {product}.", text: "GRWM", product: false, visual: "Sits at a vanity, chatty and relaxed." },
      { beat: "Routine step before the product", sample: "First, the basics: a clean start.", text: "", product: false, visual: "Mimes an earlier routine step." },
      { beat: "The product step and what it's designed to do", sample: "Next, {product}. {benefit}.", text: "{product}", product: true, visual: "Picks up and shows the product." },
      { beat: "Finishing the routine + CTA", sample: "And that's the routine. {cta}", text: "", product: true, visual: "Final look at the camera, product in hand." },
    ],
    promptHint: "Which routine (morning, gym, night out…) and where does the product fit?",
    example: "Morning skincare routine. The serum goes after cleansing and before SPF. Calm, cosy mood.",
    tint: "from-pink-400 to-rose-600",
  },
  {
    key: "myth-fact",
    name: "Myth vs fact",
    category: "Hooks",
    tagline: "Bust a common myth, then explain the product fact.",
    length: "20–30s",
    setting: "a minimal studio with a plain backdrop",
    beats: [
      { beat: "State a common myth in the category", sample: "Myth: you have to spend ages on this to see a difference.", text: "MYTH", product: false, visual: "Skeptical expression, arms crossed." },
      { beat: "The fact that corrects it", sample: "Fact: the right product makes it simple.", text: "FACT", product: false, visual: "Points at the camera confidently." },
      { beat: "How the product fits (product facts only)", sample: "{product}: {benefit}.", text: "", product: true, visual: "Shows the product up close." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Nods, friendly." },
    ],
    promptHint: "Which myth should it bust? Keep the fact to something you can back up.",
    example: "Myth: plant protein doesn't build muscle. Fact: complete plant proteins have all nine essential amino acids.",
    tint: "from-yellow-400 to-amber-600",
  },
  {
    key: "reply-comment",
    name: "Reply to a comment",
    category: "Trends",
    tagline: "Answer a common customer question as if replying to a comment.",
    length: "15–25s",
    setting: "a casual home office",
    beats: [
      { beat: "Read out the question (on-screen as a comment)", sample: "Someone asked: does {product} actually work for {audience}?", text: "Replying to a comment", product: false, visual: "Reads from the phone, then looks up at the camera." },
      { beat: "Direct answer with product facts", sample: "Here's what it's designed to do: {benefit}.", text: "", product: true, visual: "Holds the product up, explaining." },
      { beat: "Extra detail or limitation", sample: "Check the details on the product page to see if it fits you.", digitalSample: "Check the details at the link to see if it fits you.", text: "", product: false, visual: "Open, honest gesture." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Points toward the caption." },
    ],
    promptHint: "What question are customers asking?",
    example: "Question: is it safe for sensitive skin? Answer: fragrance-free and dermatologist tested.",
    tint: "from-cyan-500 to-blue-700",
  },
  {
    key: "asmr",
    physicalOnly: true,
    name: "ASMR close-up",
    category: "Lifestyle",
    tagline: "Soft-spoken, textures and sounds, slow and satisfying.",
    length: "15–25s",
    setting: "a softly lit table with a linen cloth",
    beats: [
      { beat: "Whispered intro", sample: "Let's take a slow look at {product}.", text: "", product: true, visual: "Extreme close-up, soft whisper, product on a linen cloth." },
      { beat: "Texture / sound moment", sample: "Listen to that.", text: "", product: true, visual: "Taps and turns the product slowly near the mic." },
      { beat: "One gentle product fact", sample: "{benefit}.", text: "", product: true, visual: "Slow, calm movements, shallow depth of field." },
      { beat: "Whispered CTA", sample: "{cta}", text: "", product: true, visual: "Leans in and whispers to the camera." },
    ],
    promptHint: "Which textures or sounds should it focus on?",
    example: "Focus on the click of the magnetic lid and the soft-touch matte finish. Whispered, very calm.",
    tint: "from-stone-400 to-stone-700",
  },
  {
    key: "hot-take",
    name: "Hot take",
    category: "Trends",
    tagline: "\"Unpopular opinion…\" bold opener, then the case.",
    length: "15–25s",
    setting: "a car interior, parked, daylight",
    beats: [
      { beat: "Bold 'unpopular opinion' opener about the category", sample: "Unpopular opinion: most {audience} are overcomplicating this.", text: "Unpopular opinion", product: false, visual: "Selfie in a parked car, animated." },
      { beat: "Make the case", sample: "You don't need ten products. You need one that does its job.", text: "", product: false, visual: "Expressive hand gestures." },
      { beat: "The product as the example (facts only)", sample: "Like {product}. {benefit}.", text: "", product: true, visual: "Holds the product up to the windscreen light." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Shrugs and smiles." },
    ],
    promptHint: "What's the bold opinion? Keep it about the category, not a competitor.",
    example: "Hot take: you don't need a 10-step skincare routine. Cheeky, confident delivery.",
    tint: "from-red-500 to-orange-700",
  },
  {
    key: "gift-guide",
    physicalOnly: true,
    name: "Gift idea",
    category: "Lifestyle",
    tagline: "\"Gift for the person who has everything.\"",
    length: "15–25s",
    setting: "a festive living room with warm lights",
    beats: [
      { beat: "Who the gift is for", sample: "Gift idea for {audience}.", text: "Gift idea", product: false, visual: "Holds a wrapped box, festive background." },
      { beat: "Reveal the product", sample: "{product}.", text: "{product}", product: true, visual: "Unwraps to reveal the product." },
      { beat: "Why it makes a good gift (product facts)", sample: "{benefit}.", text: "", product: true, visual: "Shows the product with a bow next to it." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Waves the product at the camera." },
    ],
    promptHint: "Who is the gift for, and which occasion?",
    example: "Gift for the coffee-obsessed friend, holiday season, mention the gift box option.",
    tint: "from-red-600 to-emerald-700",
  },
  {
    key: "old-vs-new",
    name: "Old way vs new way",
    category: "Demos",
    tagline: "Side-by-side contrast without naming competitors.",
    length: "20–30s",
    setting: "a bright kitchen",
    beats: [
      { beat: "The old way, shown as tedious", sample: "The old way: messy, slow, frustrating.", text: "Old way", product: false, visual: "Exaggerated struggle, slightly comedic." },
      { beat: "The new way with the product", sample: "The new way: {product}.", text: "New way", product: true, visual: "Calm, does it effortlessly with the product." },
      { beat: "What makes it better (product facts)", sample: "{benefit}.", text: "", product: true, visual: "Close-up of the product in use." },
      { beat: "Call to action", sample: "{cta}", text: "", product: true, visual: "Satisfied nod to camera." },
    ],
    promptHint: "What is the old way people do it today? Don't name a competitor.",
    example: "Old way: juggling three apps to split a bill. New way: one tap in the app splits it instantly.",
    tint: "from-violet-500 to-slate-800",
  },
];

/** Templates that work for what the campaign promotes. */
export function templatesFor(kind: ProductKind): VideoTemplate[] {
  return isDigital(kind) ? VIDEO_TEMPLATES.filter((t) => !t.physicalOnly) : VIDEO_TEMPLATES;
}

export function findTemplate(key: string): VideoTemplate | undefined {
  return VIDEO_TEMPLATES.find((t) => t.key === key);
}

/** Thumbnail showing what the format looks like. Rendered by prisma/render-template-art.ts; every template needs one. */
export function templateArt(key: string): string {
  return `/templates/${key}.webp`;
}

/** Script-writer instructions for writing a new UGC script from a template and a brand prompt. */
export function templateBrief(t: VideoTemplate, prompt: string, shots = t.beats.length): string {
  const beats = t.beats.map((b, i) => `${i + 1}. ${b.beat}${b.product ? " (product on screen)" : ""}`).join("\n");
  return [
    `## Video template: ${t.name}`,
    t.tagline,
    `Default setting: ${t.setting}.`,
    shots === t.beats.length
      ? `Write exactly one shot per beat, in this order:\n${beats}`
      : `Write ${shots} shots. Keep this order, giving a beat several shots or merging beats to get there:\n${beats}`,
    t.key === FREESTYLE_KEY ? "This template is freeform: the beats above are only a fallback; follow the brand's prompt for structure." : "",
    prompt.trim() ? `## The brand's prompt for this video\n${prompt.trim()}` : "## The brand's prompt\n(none: use the campaign details)",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Extra rules on top of the AI-presenter adaptation rules when writing from a template. */
export const TEMPLATE_SYSTEM = `There is no source script here. Write a new short-form UGC video script from the template's beats and the brand's prompt.
- Follow the brand's prompt wherever it doesn't break a rule; when it does (e.g. it asks the presenter to claim personal results), follow the rule and say so in "changes".
- Use only product facts from the campaign details and the prompt.
- Put an offer code or URL from the prompt in the cta or the last line, exactly as written.
- "changes" lists only what you could not do as asked, and why. Leave it empty if you followed the prompt fully.`;

function firstLine(s: string): string {
  return s.split(/\n|(?<=[.!?])\s/).map((x) => x.trim()).find(Boolean) ?? "";
}

/** Offline script from a template, used when no LLM is configured. */
export function mockFromTemplate(
  t: VideoTemplate,
  ctx: { product: string; description: string; benefits: string; problems: string; audience: string; cta: string; kind?: ProductKind },
  prompt: string,
): AdaptedScript {
  const digital = isDigital(ctx.kind ?? "product");
  const benefit = (firstLine(ctx.benefits) || firstLine(ctx.description) || "it keeps things simple").replace(/[.!?]+$/, "");
  const fill = (s: string) =>
    s
      .replaceAll("{product}", ctx.product || "this")
      .replaceAll("{benefit}", benefit.charAt(0).toLowerCase() + benefit.slice(1))
      .replaceAll("{problem}", (firstLine(ctx.problems) || "you're short on time").replace(/[.!?]+$/, "").toLowerCase())
      .replaceAll("{audience}", (ctx.audience || "people").replace(/[.!?]+$/, ""))
      .replaceAll("{cta}", ctx.cta || `Tap the link to check out ${ctx.product || "it"}.`)
      .replace(/\s{2,}/g, " ")
      .trim();
  const shots = t.beats.slice(0, 6).map((b) => ({
    line: fill((digital && b.digitalSample) || b.sample),
    onScreenText: fill(b.text),
    visual: `${digital && b.product ? "Holds a phone, screen facing away, and talks to the camera." : b.visual} Setting: ${t.setting.replace(digital ? ", product within reach" : "", "")}.`,
    showProduct: b.product,
  }));
  const changes = ["Offline mode: lines come from the template, not your prompt. Add ANTHROPIC_API_KEY to write from your prompt."];
  if (prompt.trim()) changes.push(`Your prompt was saved but not applied offline: "${prompt.trim().slice(0, 120)}${prompt.trim().length > 120 ? "…" : ""}"`);
  return { shots, cta: ctx.cta || (digital ? `Try ${ctx.product || "it"} today` : `Shop ${ctx.product || "now"}`), changes };
}
