import type { SectionKey } from "./campaign-schema";

/**
 * Shape version of stored section content. When a section schema changes incompatibly:
 * bump this, and add MIGRATIONS[oldVersion] for each affected section. Rows are upgraded
 * when read, so old versions, history and templates keep working without a backfill.
 */
export const SECTION_SCHEMA_VERSION = 1;

type Migration = (content: unknown) => unknown;
export type SectionMigrations = Record<number, Partial<Record<SectionKey, Migration>>>;

/** MIGRATIONS[n] upgrades content from version n to n + 1. */
const MIGRATIONS: SectionMigrations = {};

export function upgradeContent(key: SectionKey, content: unknown, from: number, to = SECTION_SCHEMA_VERSION, migrations = MIGRATIONS): unknown {
  let out = content;
  for (let v = from; v < to; v++) out = migrations[v]?.[key]?.(out) ?? out;
  return out;
}
