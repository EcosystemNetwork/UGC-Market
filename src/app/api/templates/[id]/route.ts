import { db } from "@/lib/db";
import { apiCtx, err, json } from "@/lib/http";
import { audit } from "@/lib/audit";

export async function DELETE(_req: Request, { params }: RouteContext<"/api/templates/[id]">) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const res = await db.campaignTemplate.deleteMany({ where: { id, organizationId: ctx.org.id } });
  if (!res.count) return err("Template not found", 404);
  await audit(ctx.org.id, ctx.user.id, "template.deleted", "template", id);
  return json({ ok: true });
}
