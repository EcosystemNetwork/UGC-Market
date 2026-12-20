import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { audit } from "@/lib/audit";
import { applyShortlistedModel, withdrawShortlistedModel } from "@/lib/marketplace/service";
import { BOOKING_SOURCES, bookabilityProblems, isModelStyle, jsonStrings, type BookingSource } from "@/lib/models";

type Body = { modelId?: unknown; style?: unknown; source?: unknown; reason?: unknown };

function parse(body: Body | null) {
  const modelId = typeof body?.modelId === "string" ? body.modelId : "";
  const style = typeof body?.style === "string" ? body.style : "";
  return { modelId, style };
}

/** The campaign's shortlist: models the brand has added, in the style they chose. */
export async function GET(_req: Request, { params }: RouteContext<"/api/campaigns/[id]/models">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const rows = await db.campaignModel.findMany({
    where: { campaignId: c.id, status: { in: ["proposed", "booked"] } },
    orderBy: { createdAt: "asc" },
    include: { model: { select: { name: true } } },
  });
  return json({ shortlist: rows.map((r) => ({ modelId: r.modelId, name: r.model.name, style: r.style, source: r.source, status: r.status })) });
}

/** Add a model, in one style, to the campaign's shortlist. */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/models">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);

  const body = await readJson<Body>(req);
  const { modelId, style } = parse(body);
  const source: BookingSource = (BOOKING_SOURCES as readonly string[]).includes(body?.source as string) ? (body!.source as BookingSource) : "brand_pick";
  if (source === "applied") return err("Applications come from the model side, not this endpoint.");
  if (!isModelStyle(style)) return err("Pick a style.");

  // Core roster models, or a model uploaded by this organization.
  const model = await db.ugcModel.findFirst({
    where: { id: modelId, OR: [{ isCore: true }, { ownerOrgId: ctx.org.id }] },
    include: { styles: true },
  });
  if (!model) return err("That model isn't available.");
  const problems = bookabilityProblems(
    {
      ...model,
      languages: jsonStrings(model.languages),
      niches: jsonStrings(model.niches),
      platforms: jsonStrings(model.platforms),
      tone: jsonStrings(model.tone),
    },
    style,
  );
  if (problems.length) return err(`${model.name} can't be shortlisted: ${problems.join("; ")}.`);

  const reason = typeof body?.reason === "string" ? body.reason.slice(0, 500) : null;
  await db.campaignModel.upsert({
    where: { campaignId_modelId_style: { campaignId: c.id, modelId: model.id, style } },
    create: { campaignId: c.id, modelId: model.id, style, source, status: "booked", reason },
    update: { status: "booked" },
  });
  await applyShortlistedModel(c.id, model.id, style, reason);
  await audit(ctx.org.id, ctx.user.id, "campaign.model_shortlisted", "campaign", c.id);
  return json({ ok: true });
}

/** Remove a model/style from the shortlist. The row is kept as "removed" for history. */
export async function DELETE(req: Request, { params }: RouteContext<"/api/campaigns/[id]/models">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);

  const { modelId, style } = parse(await readJson<Body>(req));
  const { count } = await db.campaignModel.updateMany({
    where: { campaignId: c.id, modelId, style, status: { not: "removed" } },
    data: { status: "removed" },
  });
  if (count === 0) return err("That model isn't on the shortlist.", 404);
  await withdrawShortlistedModel(c.id, modelId, style);
  await audit(ctx.org.id, ctx.user.id, "campaign.model_removed", "campaign", c.id);
  return json({ ok: true });
}
