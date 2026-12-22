import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign, snapshot } from "@/lib/campaigns";
import { isSectionKey } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import { SECTION_SCHEMA_VERSION } from "@/lib/section-versions";
import { getUsage } from "@/lib/plans";
import { audit } from "@/lib/audit";

/** Save a whole campaign, or one section, as a reusable template. */
export async function POST(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const body = await readJson<{ campaignId?: string; sectionKey?: string; name?: string }>(req);
  const c = body?.campaignId ? await findCampaign(ctx.org.id, body.campaignId) : null;
  if (!c) return err("Campaign not found", 404);

  const usage = await getUsage(ctx.org.id);
  const count = await db.campaignTemplate.count({ where: { organizationId: ctx.org.id } });
  if (count >= usage.limits.templates) return err(`The ${usage.limits.name} plan holds ${usage.limits.templates} templates. Delete one or upgrade.`, 402);

  let kind = "campaign";
  let data: unknown;
  let name = body?.name?.trim();
  if (body?.sectionKey) {
    if (!isSectionKey(body.sectionKey)) return err("Unknown section");
    const sec = (await currentSections(c.id))[body.sectionKey];
    if (!sec) return err("That section hasn't been generated yet.");
    kind = "section";
    data = { sectionKey: body.sectionKey, content: sec.content, schemaVersion: SECTION_SCHEMA_VERSION, fromCampaign: c.name };
    name ||= `${c.name}: ${body.sectionKey}`;
  } else {
    data = await snapshot(c.id);
    name ||= c.name;
  }
  const t = await db.campaignTemplate.create({
    data: { organizationId: ctx.org.id, name: name!.slice(0, 120), kind, templateData: data as Prisma.InputJsonValue },
  });
  await audit(ctx.org.id, ctx.user.id, "template.created", "template", t.id);
  return json({ id: t.id });
}
