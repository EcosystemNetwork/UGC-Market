import { db } from "@/lib/db";
import { apiCtx, err, json, readJson, respond } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { closeBrief, publishBrief, saveBrief, type Actor, type BriefFields } from "@/lib/marketplace/service";
import { brandBriefView } from "@/lib/marketplace/views";

/** The campaign's paid brief with its applicants and hires, or null if it has none yet. */
export async function GET(_req: Request, { params }: RouteContext<"/api/campaigns/[id]/brief">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const b = await db.brief.findUnique({ where: { campaignId: c.id } });
  return json({ brief: b ? await brandBriefView(b.id) : null });
}

/** Create or edit the brief (title, summary, price per creator, slots, who can apply, deadlines). */
export async function PUT(req: Request, { params }: RouteContext<"/api/campaigns/[id]/brief">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const actor: Actor = { orgId: ctx.org.id, userId: ctx.user.id, via: "app" };
  return respond(await saveBrief(actor, id, (await readJson<BriefFields>(req)) ?? {}));
}

/** { action: "publish" | "close" } */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/brief">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const b = await db.brief.findFirst({ where: { campaignId: id, organizationId: ctx.org.id } });
  if (!b) return err("Save the brief first.", 404);
  const actor: Actor = { orgId: ctx.org.id, userId: ctx.user.id, via: "app" };
  const body = await readJson<{ action?: string }>(req);
  if (body?.action === "publish") return respond(await publishBrief(actor, b.id));
  if (body?.action === "close") return respond(await closeBrief(actor, b.id));
  return err("action must be publish or close.");
}
