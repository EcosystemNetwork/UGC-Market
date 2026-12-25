import "server-only";
import { z } from "zod";
import { getProvider } from "../ai/provider";
import { SYSTEM_BASE } from "../ai/prompts";
import { ADAPT_SYSTEM, AdaptedScriptSchema, MAX_WORDS_PER_SHOT, enforcePresenterRules, fitShots, shotSeconds, shotsFor, type AdaptedScript, type ProductFacts } from "./compose";

/** Shots written per request. Longer videos are planned as chapters and written one chapter at a time. */
export const SHOTS_PER_CHAPTER = 10;

const OutlineSchema = z.object({
  chapters: z.array(z.object({ title: z.string(), covers: z.string() })).min(1).max(20),
});

const OUTLINE_SYSTEM = `You plan longer product videos delivered by one openly AI-generated presenter speaking to camera.
- Split the video into chapters that each cover something different, in an order that builds: hook and problem, what the product is, how it works, how to use it, who it suits, common questions, recap and call to action.
- Use only facts from the brief. Never plan testimonials, personal stories, results, statistics or reviews that aren't in it.
- "covers" lists the specific points for that chapter, so no two chapters repeat each other.`;

function lengthRule(seconds: number, shots: number) {
  return `## Length\nThis part runs ${seconds} seconds. Write exactly ${shots} shots. Except for the hook, each line is 14 to ${MAX_WORDS_PER_SHOT - 2} words, so it fills an 8-second clip.`;
}

/**
 * Write the presenter's script for a video of `seconds`, already checked against the presenter rules and
 * trimmed so it never runs longer than that. `context` builds the prompt for a number of shots.
 */
export async function writeScript(o: {
  seconds: number;
  system: string[];
  context: (shots: number) => string;
  facts: ProductFacts;
  mock: () => AdaptedScript;
  onProgress?: (done: number, total: number) => Promise<unknown>;
}): Promise<AdaptedScript> {
  const provider = getProvider();
  const system = [SYSTEM_BASE, ADAPT_SYSTEM, ...o.system].join("\n\n");
  const total = shotsFor(o.seconds);
  const write = (prompt: string) => provider.structured({ stage: "video script", schema: AdaptedScriptSchema, system, prompt, mock: o.mock, effort: "low" });
  // Backstop for every writer: no personal-use, results or unsupported claims.
  const check = (a: AdaptedScript, seconds: number) => fitShots(enforcePresenterRules(a, o.facts), seconds);

  if (total <= SHOTS_PER_CHAPTER) return check(await write([o.context(total), lengthRule(o.seconds, total)].join("\n\n")), o.seconds);

  const parts = Math.ceil(total / SHOTS_PER_CHAPTER);
  const outline = await provider.structured({
    stage: "video outline",
    schema: OutlineSchema,
    system: `${SYSTEM_BASE}\n\n${OUTLINE_SYSTEM}`,
    prompt: `${o.context(total)}\n\n## Length\nThe whole video runs ${Math.round(o.seconds / 60)} minutes. Plan exactly ${parts} chapters.`,
    mock: () => ({ chapters: Array.from({ length: parts }, (_, i) => ({ title: `Part ${i + 1}`, covers: "Product facts" })) }),
    effort: "low",
  });
  const chapters = outline.chapters.slice(0, parts);
  const plan = chapters.map((c, i) => `${i + 1}. ${c.title}: ${c.covers}`).join("\n");

  const out: AdaptedScript = { shots: [], cta: "", changes: [] };
  let left = o.seconds;
  for (const [i, c] of chapters.entries()) {
    const seconds = Math.round(left / (chapters.length - i));
    const shots = shotsFor(seconds);
    const last = i === chapters.length - 1;
    const part = check(
      await write(
        [
          o.context(shots),
          `## The whole video\n${plan}`,
          `## Write only chapter ${i + 1}: ${c.title}\n${c.covers}`,
          i ? `The video is already under way: don't greet, re-introduce the product or repeat earlier points. The previous lines were:\n${out.shots.slice(-3).map((s) => `- ${s.line}`).join("\n")}` : "Open with the hook.",
          last ? "This is the final chapter: lead into the call to action." : "More chapters follow: don't wrap up or give a call to action yet.",
          lengthRule(seconds, shots),
        ].join("\n\n"),
      ),
      seconds,
    );
    out.shots.push(...part.shots);
    out.cta = part.cta;
    out.changes.push(...part.changes);
    left -= part.shots.reduce((sum, s) => sum + shotSeconds(s), 0);
    await o.onProgress?.(i + 1, chapters.length);
  }
  return out;
}
