import { beforeEach, expect, it, vi } from "vitest";

const calls: { stage: string; prompt: string }[] = [];
vi.mock("@/lib/ai/provider", () => ({
  getProvider: () => ({
    structured: async (r: { stage: string; prompt: string }) => {
      calls.push(r);
      if (r.stage === "video outline") return { chapters: Array.from({ length: Number(/exactly (\d+) chapters/.exec(r.prompt)![1]) }, (_, i) => ({ title: `T${i}`, covers: "c" })) };
      const n = Number(/exactly (\d+) shots/.exec(r.prompt)![1]);
      const line = "The bottle keeps cold water cold while you walk to work and back again on hot days";
      return { shots: Array.from({ length: n }, () => ({ line, onScreenText: "", visual: "", showProduct: false })), cta: `cta ${calls.length}`, changes: [] };
    },
  }),
}));
import { shotSeconds } from "@/lib/video/compose";
import { writeScript } from "@/lib/video/script";

beforeEach(() => void (calls.length = 0));
const write = (seconds: number) => writeScript({ seconds, system: [], context: () => "ctx", facts: { name: "Bottle", benefits: "", description: "" }, mock: () => { throw new Error("unused"); } });

it.each([30, 60, 300, 1200])("fills but never exceeds a %i-second video", async (seconds) => {
  const a = await write(seconds);
  const total = a.shots.reduce((s, x) => s + shotSeconds(x), 0);
  expect(total).toBeLessThanOrEqual(seconds);
  expect(total).toBeGreaterThanOrEqual(seconds * 0.8);
});

it("writes a long video chapter by chapter, with one ending", async () => {
  const a = await write(300);
  expect(calls[0].stage).toBe("video outline");
  expect(calls[1].prompt).toContain("Open with the hook");
  expect(calls[2].prompt).toContain("don't greet");
  expect(calls.filter((c) => c.prompt.includes("lead into the call to action"))).toHaveLength(1);
  expect(a.cta).toBe(`cta ${calls.length}`);
});
