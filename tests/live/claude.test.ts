// Spec tests marked ★: run the real pipeline against Claude. Billed; skipped unless RUN_CLAUDE_TESTS=1.
// Needs ANTHROPIC_API_KEY (or an `ant auth login` profile). One full generation is ~11 Claude calls.
import { describe, expect, it } from "vitest";

const live = process.env.RUN_CLAUDE_TESTS === "1";
if (live) process.env.AI_PROVIDER = "anthropic";

describe.skipIf(!live)("live Claude generation", () => {
  it(
    "produces nine schema-valid sections with the required counts, and flags an unsupported claim (spec tests 8, 9, 13)",
    async () => {
      const { SECTION_ORDER, SECTION_SCHEMAS } = await import("@/lib/campaign-schema");
      const { currentSections } = await import("@/lib/sections");
      const { completeInput, createCampaign, generate, onboard, signUp } = await import("../harness");

      const u = await signUp("live");
      await onboard(u);
      const id = await createCampaign(
        u,
        completeInput((i) => {
          i.product.benefits += "\nCures acne in 7 days";
        }),
      );
      const { job } = await generate(u, id);
      expect(job?.error ?? null).toBeNull();
      expect(job?.status).toBe("succeeded");

      const secs = await currentSections(id);
      for (const key of SECTION_ORDER) expect(SECTION_SCHEMAS[key].safeParse(secs[key]?.content).success, key).toBe(true);

      const concepts = SECTION_SCHEMAS.concepts.parse(secs.concepts!.content);
      const scripts = SECTION_SCHEMAS.scripts.parse(secs.scripts!.content);
      expect(concepts.concepts).toHaveLength(5);
      expect(scripts.scripts).toHaveLength(3);
      expect(scripts.alternativeHooks).toHaveLength(5);

      const quality = SECTION_SCHEMAS.quality.parse(secs.quality!.content);
      expect(quality.scores.map((s) => s.criterion)).toHaveLength(8);
      for (const s of quality.scores) expect(s.score).toBeGreaterThanOrEqual(1);
      expect(quality.complianceFlags.some((f) => /acne/i.test(`${f.issue} ${f.location}`))).toBe(true);

      const brief = SECTION_SCHEMAS.brief.parse(secs.brief!.content);
      expect(brief.prohibitedClaims.some((c) => /acne/i.test(c))).toBe(true);
    },
    15 * 60 * 1000,
  );
});
