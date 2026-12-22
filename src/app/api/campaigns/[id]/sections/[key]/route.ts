import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { isSectionKey, SECTION_SCHEMAS } from "@/lib/campaign-schema";
import { currentSections, saveSection, setApproved } from "@/lib/sections";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

/** Manual edit: saves a new version. */
export async function PUT(req: Request, { params }: RouteContext<"/api/campaigns/[id]/sections/[key]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  if (!isSectionKey(key)) return err("Unknown section", 404);
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ content?: unknown }>(req);
  const parsed = SECTION_SCHEMAS[key].safeParse(body?.content);
  if (!parsed.success) return err("That edit doesn't match the section's structure.");
  const cur = (await currentSections(c.id))[key];
  const row = await saveSection(c.id, key, parsed.data, "manual", ctx.user.id, { approved: cur?.approved });
  await db.campaign.update({ where: { id: c.id }, data: { updatedAt: new Date() } });
  await audit(ctx.org.id, ctx.user.id, "section.edited", "campaign", c.id);
  return json({ ok: true, version: row.version });
}

/** Approve/unapprove. Approved sections are kept when the campaign is regenerated. */
export async function PATCH(req: Request, { params }: RouteContext<"/api/campaigns/[id]/sections/[key]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  if (!isSectionKey(key)) return err("Unknown section", 404);
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ approved?: boolean }>(req);
  const row = await setApproved(c.id, key, Boolean(body?.approved));
  if (!row) return err("Nothing to approve yet", 404);
  await audit(ctx.org.id, ctx.user.id, body?.approved ? "section.approved" : "section.unapproved", "campaign", c.id);
  return json({ ok: true, approved: row.approved });
}
