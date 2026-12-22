import { Prisma } from "@prisma/client";
import { db } from "./db";
import { emptyInput, isSectionKey, normalizeInput, type CampaignInput, type SectionKey } from "./campaign-schema";
import { currentSections, type GeneratedFrom } from "./sections";
import { SECTION_SCHEMA_VERSION, upgradeContent } from "./section-versions";

/** A campaign frozen for copying or a template. Templates saved before `meta` existed don't have it. */
export type CampaignSnapshot = {
  input?: unknown;
  sections?: Record<string, unknown>;
  meta?: { schemaVersion: number; generatedFrom: Partial<Record<SectionKey, GeneratedFrom>>; script: { itemIndex: number; itemTitle: string } | null };
};

/** Tenant-scoped lookup: a campaign is only visible to its own organization. */
export function findCampaign(organizationId: string, id: string) {
  return db.campaign.findFirst({ where: { id, organizationId } });
}

function toDate(s: string): Date | null {
  if (!s) return null;
  // Date-only values ("2027-01-10") are stored at noon UTC so they show as the same day in every timezone.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
  return isNaN(d.getTime()) ? null : d;
}

/** Denormalized columns derived from the wizard input, for lists and the dashboard. */
export function derivedColumns(input: CampaignInput) {
  const budget = parseFloat(input.config.budget.replace(/[^0-9.]/g, ""));
  const creators = parseInt(input.config.creatorCount, 10);
  return {
    name: input.config.name.trim() || input.product.name.trim() || "Untitled campaign",
    budget: isNaN(budget) ? null : budget,
    creatorCount: isNaN(creators) ? null : creators,
    applicationDeadline: toDate(input.config.applicationDeadline),
    submissionDeadline: toDate(input.config.submissionDeadline),
  };
}

/** Starting input for a new campaign, prefilled from the brand profile. */
export async function initialInput(organizationId: string): Promise<CampaignInput> {
  const bp = await db.brandProfile.findUnique({ where: { organizationId } });
  const org = await db.organization.findUnique({ where: { id: organizationId } });
  const input = emptyInput();
  if (bp) {
    input.audience.personas = bp.audience;
    input.audience.geography = bp.location ?? "";
    input.config.platforms = Array.isArray(bp.platforms) ? (bp.platforms as string[]) : [];
    input.config.budget = bp.typicalBudget ?? "";
  }
  if (org?.industry) input.product.category = org.industry;
  return input;
}

/** Copy a campaign (or a template's data) into a new draft. Sections copy as version 1. */
export async function cloneIntoNewCampaign(
  organizationId: string,
  userId: string,
  source: CampaignSnapshot,
  nameSuffix: string,
) {
  const input = normalizeInput(source.input);
  input.config.name = `${input.config.name || "Campaign"} ${nameSuffix}`.trim();
  const sections = Object.entries(source.sections ?? {}).filter((e): e is [SectionKey, unknown] => isSectionKey(e[0]));
  const { meta } = source;
  return db.campaign.create({
    data: {
      organizationId,
      input: input as unknown as Prisma.InputJsonValue,
      status: sections.length ? "generated" : "draft",
      wizardStep: 1,
      ...derivedColumns(input),
      sections: {
        create: sections.map(([key, content]) => ({
          key,
          version: 1,
          content: upgradeContent(key, content, meta?.schemaVersion ?? 1) as Prisma.InputJsonValue,
          schemaVersion: SECTION_SCHEMA_VERSION,
          generatedFrom: meta?.generatedFrom[key],
          source: "template",
          createdById: userId,
        })),
      },
      selections: meta?.script ? { create: { ...meta.script, sectionKey: "scripts", sectionVersion: 1, selectedById: userId } } : undefined,
    },
  });
}

export async function snapshot(campaignId: string): Promise<CampaignSnapshot> {
  const c = await db.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const secs = await currentSections(campaignId);
  const script = await db.campaignSelection.findUnique({
    where: { campaignId_sectionKey: { campaignId, sectionKey: "scripts" } },
    select: { itemIndex: true, itemTitle: true },
  });
  return {
    input: c.input,
    sections: Object.fromEntries(Object.entries(secs).map(([k, s]) => [k, s!.content])),
    meta: {
      schemaVersion: SECTION_SCHEMA_VERSION,
      generatedFrom: Object.fromEntries(Object.entries(secs).flatMap(([k, s]) => (s!.generatedFrom ? [[k, s!.generatedFrom]] : []))),
      script,
    },
  };
}
