import { Prisma } from "@prisma/client";
import { db } from "./db";
import { SECTION_SCHEMAS, isSectionKey, type SectionKey } from "./campaign-schema";

export type CurrentSection = { key: SectionKey; version: number; content: unknown; approved: boolean; source: string; createdAt: Date };

/** Latest version of each section for a campaign. */
export async function currentSections(campaignId: string): Promise<Partial<Record<SectionKey, CurrentSection>>> {
  const rows = await db.campaignSection.findMany({
    where: { campaignId },
    orderBy: [{ key: "asc" }, { version: "desc" }],
    select: { key: true, version: true, content: true, approved: true, source: true, createdAt: true },
  });
  const out: Partial<Record<SectionKey, CurrentSection>> = {};
  for (const r of rows) {
    if (!isSectionKey(r.key) || out[r.key]) continue;
    out[r.key] = { ...r, key: r.key };
  }
  return out;
}

/** Append a new version. Approval carries forward on manual edits only. Retries on version races. */
export async function saveSection(
  campaignId: string,
  key: SectionKey,
  content: unknown,
  source: string,
  userId: string | null,
  approved = false,
) {
  const parsed = SECTION_SCHEMAS[key].parse(content);
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await db.campaignSection.findFirst({ where: { campaignId, key }, orderBy: { version: "desc" }, select: { version: true } });
    try {
      return await db.campaignSection.create({
        data: {
          campaignId,
          key,
          version: (last?.version ?? 0) + 1,
          content: parsed as Prisma.InputJsonValue,
          source,
          approved,
          createdById: userId,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
  throw new Error("Couldn't save the section; please retry.");
}

export async function setApproved(campaignId: string, key: SectionKey, approved: boolean) {
  const last = await db.campaignSection.findFirst({ where: { campaignId, key }, orderBy: { version: "desc" } });
  if (!last) return null;
  return db.campaignSection.update({ where: { id: last.id }, data: { approved } });
}
