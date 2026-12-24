import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AdaptedScriptSchema, MAX_WORDS_PER_SHOT, wordCount } from "@/lib/video/compose";
import { FREESTYLE_KEY, TEMPLATE_CATEGORIES, VIDEO_TEMPLATES, findTemplate, mockFromTemplate, templateArt, templateBrief, templatesFor } from "@/lib/video/templates";

const ctx = {
  product: "GlowDrop Serum",
  description: "A fragrance-free vitamin C serum. Absorbs in seconds.",
  benefits: "Brightens dull skin\nFragrance-free",
  problems: "Your skin looks tired by noon.",
  audience: "busy professionals",
  cta: "Use code GLOW10 for 10% off",
};

describe("video templates", () => {
  it("have unique keys, known categories and 2–6 beats", () => {
    const keys = VIDEO_TEMPLATES.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(findTemplate(FREESTYLE_KEY)).toBeDefined();
    for (const t of VIDEO_TEMPLATES) {
      expect(TEMPLATE_CATEGORIES).toContain(t.category);
      expect(t.beats.length).toBeGreaterThanOrEqual(2);
      expect(t.beats.length).toBeLessThanOrEqual(6);
      expect(t.example.length).toBeGreaterThan(10);
    }
  });

  it("each have a thumbnail (run prisma/render-template-art.ts after adding one)", () => {
    for (const t of VIDEO_TEMPLATES) expect(existsSync(path.join(process.cwd(), "public", templateArt(t.key))), t.key).toBe(true);
  });

  it("never script personal use or results for the AI presenter (FTC 16 CFR 465)", () => {
    const personal = /\b(i've been using|i use|i used|my skin|changed my life|i love|my results|i tried)\b/i;
    for (const t of VIDEO_TEMPLATES) for (const b of t.beats) expect(`${t.key}: ${b.sample}`).not.toMatch(personal);
  });

  it("builds a valid offline script for every template, with every placeholder filled", () => {
    for (const t of VIDEO_TEMPLATES) {
      const s = mockFromTemplate(t, ctx, "make it upbeat");
      expect(AdaptedScriptSchema.safeParse(s).success, t.key).toBe(true);
      expect(s.shots).toHaveLength(t.beats.length);
      for (const shot of s.shots) {
        expect(`${shot.line} ${shot.onScreenText}`, t.key).not.toMatch(/[{}]/);
        expect(wordCount(shot.line), `${t.key}: ${shot.line}`).toBeLessThanOrEqual(MAX_WORDS_PER_SHOT);
      }
      expect(s.changes.join(" ")).toContain("make it upbeat");
    }
    const pitch = mockFromTemplate(findTemplate("talking-head")!, ctx, "");
    expect(pitch.shots.at(-1)!.line).toBe(ctx.cta);
    expect(pitch.shots.some((s) => s.line.includes("brightens dull skin"))).toBe(true);
  });

  it("puts the beats in order and the brand's prompt into the brief", () => {
    const t = findTemplate("unboxing")!;
    const brief = templateBrief(t, "Make the leak-proof lid the reveal.");
    expect(brief).toContain("Unboxing reveal");
    expect(brief.indexOf("1. Tease")).toBeLessThan(brief.indexOf("2. Opening"));
    expect(brief).toContain("Make the leak-proof lid the reveal.");
    expect(templateBrief(t, "  ")).toContain("(none: use the campaign details)");
  });

  it("for apps and websites, leaves out object-only templates and never has the presenter hold a product", () => {
    expect(templatesFor("product")).toHaveLength(VIDEO_TEMPLATES.length);
    const keys = templatesFor("app").map((t) => t.key);
    expect(keys).toContain("talking-head");
    for (const k of ["unboxing", "asmr", "gift-guide"]) expect(keys).not.toContain(k);
    for (const t of templatesFor("website")) {
      const s = mockFromTemplate(t, { ...ctx, product: "SplitEasy", cta: "", kind: "website" }, "");
      expect(s.cta).toBe("Try SplitEasy today");
      for (const shot of s.shots) {
        expect(`${shot.line} ${shot.onScreenText}`, t.key).not.toMatch(/[{}]|small amount|work it in/);
        if (shot.showProduct) expect(shot.visual, t.key).toContain("Holds a phone");
      }
    }
  });
});
