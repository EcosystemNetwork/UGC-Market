import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { cloneIntoNewCampaign, derivedColumns, findCampaign, initialInput, snapshot } from "@/lib/campaigns";
import { audit } from "@/lib/audit";

/**
 * Create a draft. Optionally from a template ({templateId}) or as a copy ({duplicateOf}).
 * {mode: "studio"} sends the brand to the Studio (influencer, product, prompt) instead of the full wizard;
 * {videoTemplate} preselects a Studio video template.
 */
export async function POST(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const body = (await readJson<{ templateId?: string; duplicateOf?: string; mode?: string; videoTemplate?: string }>(req)) ?? {};

  if (body.duplicateOf) {
    const src = await findCampaign(ctx.org.id, body.duplicateOf);
    if (!src) return err("Campaign not found", 404);
    const c = await cloneIntoNewCampaign(ctx.org.id, ctx.user.id, await snapshot(src.id), "(copy)");
    await audit(ctx.org.id, ctx.user.id, "campaign.duplicated", "campaign", c.id);
    return json({ id: c.id, next: `/campaigns/${c.id}/setup` });
  }

  if (body.templateId) {
    const t = await db.campaignTemplate.findFirst({ where: { id: body.templateId, organizationId: ctx.org.id, kind: "campaign" } });
    if (!t) return err("Template not found", 404);
    const data = t.templateData as { input?: unknown; sections?: Record<string, unknown> };
    const c = await cloneIntoNewCampaign(ctx.org.id, ctx.user.id, { input: data.input, sections: data.sections ?? {} }, "");
    await audit(ctx.org.id, ctx.user.id, "campaign.from_template", "campaign", c.id);
    return json({ id: c.id, next: `/campaigns/${c.id}/setup` });
  }

  const input = await initialInput(ctx.org.id);
  const c = await db.campaign.create({
    data: { organizationId: ctx.org.id, input: input as unknown as Prisma.InputJsonValue, ...derivedColumns(input), name: "Untitled campaign" },
  });
  await audit(ctx.org.id, ctx.user.id, "campaign.created", "campaign", c.id);
  if (body.mode === "studio") {
    const t = typeof body.videoTemplate === "string" && /^[a-z0-9-]{1,40}$/.test(body.videoTemplate) ? `?template=${body.videoTemplate}` : "";
    return json({ id: c.id, next: `/campaigns/${c.id}/studio${t}` });
  }
  return json({ id: c.id, next: `/campaigns/${c.id}/setup` });
}
