import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { derivedColumns, findCampaign } from "@/lib/campaigns";
import { CAMPAIGN_STATUSES, MANUAL_STATUSES, normalizeInput, type CampaignStatus } from "@/lib/campaign-schema";
import { audit } from "@/lib/audit";

const LIVE_HIRE = ["awaiting_funding", "funded", "submitted", "revision_requested", "approved", "disputed"];

export async function GET(_req: Request, { params }: RouteContext<"/api/campaigns/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  return json(c);
}

/** Autosave target for the wizard, plus status changes. */
export async function PATCH(req: Request, { params }: RouteContext<"/api/campaigns/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ input?: unknown; wizardStep?: number; status?: string }>(req);
  if (!body) return err("Invalid request");

  const data: Prisma.CampaignUpdateInput = {};
  if (body.input !== undefined) {
    const input = normalizeInput(body.input);
    Object.assign(data, { input: input as unknown as Prisma.InputJsonValue, ...derivedColumns(input) });
  }
  if (typeof body.wizardStep === "number") data.wizardStep = Math.min(6, Math.max(1, Math.round(body.wizardStep)));
  if (body.status !== undefined) {
    if (!(CAMPAIGN_STATUSES as readonly string[]).includes(body.status)) return err("Unknown status");
    if (!MANUAL_STATUSES.includes(body.status as CampaignStatus))
      return err("That status is set automatically by the creator marketplace.");
    data.status = body.status;
  }
  const updated = await db.campaign.update({ where: { id: c.id }, data });
  if (body.status !== undefined) await audit(ctx.org.id, ctx.user.id, `campaign.status.${body.status}`, "campaign", c.id);
  return json({ ok: true, updatedAt: updated.updatedAt });
}

export async function DELETE(_req: Request, { params }: RouteContext<"/api/campaigns/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  // Deleting cascades to hires and their ledger, so a campaign with money or live hires on it stays.
  const { count } = await db.campaign.deleteMany({
    where: { id: c.id, NOT: { brief: { applications: { some: { OR: [{ hireStatus: { in: LIVE_HIRE } }, { ledger: { some: {} } }] } } } } },
  });
  if (!count) return err("This campaign has hires or payment records, so it can't be deleted. Cancel any open hires, then set its status to Archived.", 409);
  await audit(ctx.org.id, ctx.user.id, "campaign.deleted", "campaign", c.id);
  return json({ ok: true });
}
