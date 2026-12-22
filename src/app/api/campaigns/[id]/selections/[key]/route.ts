import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { ScriptsSchema } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import { currentScript, staleSections } from "@/lib/selections";
import { SECTION_JOB_TYPES } from "@/lib/ai/pipeline";
import { audit } from "@/lib/audit";

/** Pick the script to produce. Returns the sections that were built from a different one. */
export async function PUT(req: Request, { params }: RouteContext<"/api/campaigns/[id]/selections/[key]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  if (key !== "scripts") return err("Only scripts can be selected.");
  const body = await readJson<{ itemIndex?: number; version?: number }>(req);

  const sections = await currentSections(c.id);
  if (!sections.scripts) return err("Generate the scripts first.", 404);
  const item = Number.isInteger(body?.itemIndex) ? ScriptsSchema.parse(sections.scripts.content).scripts[body!.itemIndex!] : undefined;
  if (!item) return err("That script doesn't exist.");
  if (body!.version !== sections.scripts.version) return err("The scripts changed since this page loaded. Reload and pick again.", 409);
  const busy = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: { in: SECTION_JOB_TYPES }, status: { in: ["queued", "running"] } } });
  if (busy) return err("An AI job is running on this campaign. Wait for it to finish.", 409);

  const pick = { itemIndex: body!.itemIndex!, itemTitle: item.title, sectionVersion: sections.scripts.version, selectedById: ctx.user.id, selectedAt: new Date() };
  await db.campaignSelection.upsert({
    where: { campaignId_sectionKey: { campaignId: c.id, sectionKey: "scripts" } },
    create: { campaignId: c.id, sectionKey: "scripts", ...pick },
    update: pick,
  });
  await audit(ctx.org.id, ctx.user.id, "script.selected", "campaign", c.id);
  return json({ ok: true, stale: staleSections(sections, await currentScript(c.id, sections)) });
}
