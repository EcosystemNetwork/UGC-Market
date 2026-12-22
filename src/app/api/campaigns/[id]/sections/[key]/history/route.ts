import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { isSectionKey } from "@/lib/campaign-schema";
import { saveSection, type GeneratedFrom } from "@/lib/sections";
import { upgradeContent } from "@/lib/section-versions";
import { audit } from "@/lib/audit";

export async function GET(_req: Request, { params }: RouteContext<"/api/campaigns/[id]/sections/[key]/history">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  if (!isSectionKey(key)) return err("Unknown section", 404);
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const rows = await db.campaignSection.findMany({
    where: { campaignId: c.id, key },
    orderBy: { version: "desc" },
    take: 30,
    select: { version: true, source: true, createdAt: true, content: true, approved: true, schemaVersion: true },
  });
  return json({ versions: rows.map(({ schemaVersion, ...r }) => ({ ...r, content: upgradeContent(key, r.content, schemaVersion) })) });
}

/** Restore an older version by copying it forward as the newest version. */
export async function POST(req: Request, { params }: RouteContext<"/api/campaigns/[id]/sections/[key]/history">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id, key } = await params;
  if (!isSectionKey(key)) return err("Unknown section", 404);
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const body = await readJson<{ version?: number }>(req);
  const old = await db.campaignSection.findFirst({ where: { campaignId: c.id, key, version: Number(body?.version) } });
  if (!old) return err("Version not found", 404);
  const row = await saveSection(c.id, key, upgradeContent(key, old.content, old.schemaVersion), "restore", ctx.user.id, {
    generatedFrom: old.generatedFrom as GeneratedFrom | null,
  });
  await audit(ctx.org.id, ctx.user.id, "section.restored", "campaign", c.id);
  return json({ ok: true, version: row.version });
}
