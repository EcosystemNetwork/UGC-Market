import { createHash } from "node:crypto";
import type { z } from "zod";
import { db } from "./db";
import { ScriptsSchema, SCRIPT_DERIVED, type SectionKey } from "./campaign-schema";
import type { CurrentSection } from "./sections";

const ScriptSchema = ScriptsSchema.shape.scripts.element;
export type Script = z.infer<typeof ScriptSchema>;

/** The script the campaign is producing. `explicit` is false while it is just the default (the first one). */
export type ScriptChoice = { index: number; script: Script; fingerprint: string; explicit: boolean };

type Sections = Partial<Record<SectionKey, CurrentSection>>;
type Picked = { itemIndex: number; itemTitle: string } | null;

/** Content hash. Parsing first fixes the key order, which Postgres jsonb doesn't keep. */
export function scriptFingerprint(script: unknown): string {
  return createHash("sha256").update(JSON.stringify(ScriptSchema.parse(script))).digest("hex").slice(0, 16);
}

/**
 * Find the picked script in the current version of the list. Follows it by title when an edit
 * moved it, falls back to its position when it was retitled, then to the first script.
 */
export function resolveScript(scriptsContent: unknown, picked: Picked): ScriptChoice | null {
  const parsed = ScriptsSchema.safeParse(scriptsContent);
  if (!parsed.success || !parsed.data.scripts.length) return null;
  const list = parsed.data.scripts;
  let index = 0;
  if (picked) {
    const byTitle = list.findIndex((s) => s.title === picked.itemTitle);
    if (list[picked.itemIndex]?.title === picked.itemTitle || byTitle < 0) index = picked.itemIndex < list.length ? picked.itemIndex : 0;
    else index = byTitle;
  }
  return { index, script: list[index], fingerprint: scriptFingerprint(list[index]), explicit: Boolean(picked) };
}

export async function currentScript(campaignId: string, sections: Sections): Promise<ScriptChoice | null> {
  if (!sections.scripts) return null;
  const row = await db.campaignSelection.findUnique({ where: { campaignId_sectionKey: { campaignId, sectionKey: "scripts" } } });
  return resolveScript(sections.scripts.content, row);
}

/**
 * Sections built from something other than the current choice: another script was picked, or the
 * picked one was edited since. Sections from before this was tracked only count once a script is picked.
 */
export function staleSections(sections: Sections, choice: ScriptChoice | null): SectionKey[] {
  if (!choice) return [];
  return SCRIPT_DERIVED.filter((k) => {
    const s = sections[k];
    if (!s) return false;
    return s.generatedFrom ? s.generatedFrom.script !== choice.fingerprint : choice.explicit;
  });
}
