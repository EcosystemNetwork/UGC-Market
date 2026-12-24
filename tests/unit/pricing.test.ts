import { describe, expect, it } from "vitest";
import { AI_HIRE_CENTS, AI_HIRE_SECONDS, CENTS_PER_SECOND, COST_CENTS_PER_SECOND, formatSeconds, PLAN_IDS, PLANS, SECOND_PACKS } from "@/lib/pricing";
import { MAX_AI_REVISIONS } from "@/lib/marketplace/fees";
import { fitShots, shotSeconds, shotsFor } from "@/lib/video/compose";
import { pool } from "@/lib/video/pipeline";

describe("per-second pricing", () => {
  it("every way to buy a second keeps at least 40% after what it costs us", () => {
    const rates = [CENTS_PER_SECOND, ...SECOND_PACKS.map((p) => (p.price * 100) / p.seconds), ...PLAN_IDS.filter((p) => PLANS[p].secondsPerMonth).map((p) => (PLANS[p].price * 100) / PLANS[p].secondsPerMonth)];
    for (const r of rates) expect(1 - COST_CENTS_PER_SECOND / r).toBeGreaterThanOrEqual(0.4);
    // A paid plan's rate beats buying the same seconds on their own.
    expect((PLANS.agency.price * 100) / PLANS.agency.secondsPerMonth).toBeLessThan(CENTS_PER_SECOND);
  });

  it("an AI hire covers its render and its revision", () => {
    expect(AI_HIRE_CENTS).toBeGreaterThan(AI_HIRE_SECONDS * COST_CENTS_PER_SECOND * (1 + MAX_AI_REVISIONS));
  });

  it("formats lengths", () => {
    expect([0, 45, 200, 300].map(formatSeconds)).toEqual(["0 sec", "45 sec", "3 min 20 sec", "5 min"]);
  });
});

describe("fitting a script to the length", () => {
  const shot = (line: string) => ({ line, onScreenText: "", visual: "", showProduct: false });
  const long = "word ".repeat(18).trim();

  it("never runs over, and keeps the hook and the closing line", () => {
    const a = fitShots({ shots: [shot("Hook"), shot(long), shot(long), shot(long), shot("Bye now")], cta: "", changes: [] }, 30);
    expect(a.shots.reduce((s, x) => s + shotSeconds(x), 0)).toBeLessThanOrEqual(30);
    expect([a.shots[0].line, a.shots.at(-1)!.line]).toEqual(["Hook", "Bye now"]);
    expect(a.changes.join()).toMatch(/Left out 1 shot/);
  });

  it("asks for enough shots to fill the video", () => {
    for (const s of [15, 30, 300, 1200]) expect(shotsFor(s) * 8).toBeGreaterThanOrEqual(s);
  });
});

it("starts no new clips after one fails", async () => {
  const started: number[] = [];
  await expect(
    pool([0, 1, 2, 3, 4, 5, 6, 7], 2, async (n) => {
      started.push(n);
      await new Promise((r) => setTimeout(r, 5));
      if (n === 1) throw new Error("clip failed");
    }),
  ).rejects.toThrow("clip failed");
  expect(started.length).toBeLessThanOrEqual(3);
});
