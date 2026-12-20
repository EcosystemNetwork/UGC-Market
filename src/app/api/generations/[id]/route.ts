import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { audit } from "@/lib/audit";
import { toGenerationView } from "@/lib/generations";

async function own(userId: string, orgId: string, id: string) {
  return db.generation.findFirst({
    where: { id, userId, organizationId: orgId, deletedAt: null },
    include: { campaign: { select: { name: true } }, job: { select: { status: true, progress: true, errorMessage: true } } },
  });
}

export async function GET(_req: Request, { params }: RouteContext<"/api/generations/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const g = await own(ctx.user.id, ctx.org.id, id);
  if (!g) return err("Generation not found", 404);
  return json({ generation: toGenerationView(g) });
}

/** Rename or favorite a generation. */
export async function PATCH(req: Request, { params }: RouteContext<"/api/generations/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const g = await own(ctx.user.id, ctx.org.id, id);
  if (!g) return err("Generation not found", 404);
  const body = await readJson<{ title?: unknown; favorite?: unknown }>(req);
  const data: { title?: string; favorite?: boolean } = {};
  if (typeof body?.title === "string") {
    const t = body.title.trim().slice(0, 200);
    if (!t) return err("Give it a name.");
    data.title = t;
  }
  if (typeof body?.favorite === "boolean") data.favorite = body.favorite;
  if (!Object.keys(data).length) return err("Nothing to change.");
  await db.generation.update({ where: { id: g.id }, data });
  return json({ generation: toGenerationView({ ...g, ...data }) });
}

/** Remove a generation from the library. The campaign sections and video file it points at are kept. */
export async function DELETE(_req: Request, { params }: RouteContext<"/api/generations/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const g = await own(ctx.user.id, ctx.org.id, id);
  if (!g) return err("Generation not found", 404);
  await db.generation.update({ where: { id: g.id }, data: { deletedAt: new Date() } });
  await audit(ctx.org.id, ctx.user.id, "generation.deleted", "generation", g.id);
  return json({ ok: true });
}
