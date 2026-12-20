import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { audit } from "@/lib/audit";
import { createApiKey } from "@/lib/marketplace/apikeys";

async function adminCtx() {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  if (ctx.permissions !== "owner" && ctx.permissions !== "admin") return err("Only owners and admins manage agent keys.", 403);
  return ctx;
}

export async function GET() {
  const ctx = await adminCtx();
  if (ctx instanceof Response) return ctx;
  const keys = await db.apiKey.findMany({ where: { organizationId: ctx.org.id, revokedAt: null }, orderBy: { createdAt: "desc" } });
  return json({ keys: keys.map((k) => ({ id: k.id, name: k.name, prefix: k.prefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt })) });
}

/** Create a key; the full key is in this response only. */
export async function POST(req: Request) {
  const ctx = await adminCtx();
  if (ctx instanceof Response) return ctx;
  const active = await db.apiKey.count({ where: { organizationId: ctx.org.id, revokedAt: null } });
  if (active >= 10) return err("You have 10 active keys. Revoke one first.", 409);
  const body = await readJson<{ name?: string }>(req);
  const k = await createApiKey(ctx.org.id, ctx.user.id, body?.name ?? "");
  await audit(ctx.org.id, ctx.user.id, "apikey.created", "api_key", k.id);
  return json(k);
}

export async function DELETE(req: Request) {
  const ctx = await adminCtx();
  if (ctx instanceof Response) return ctx;
  const body = await readJson<{ id?: string }>(req);
  const { count } = await db.apiKey.updateMany({ where: { id: body?.id ?? "", organizationId: ctx.org.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!count) return err("Key not found", 404);
  await audit(ctx.org.id, ctx.user.id, "apikey.revoked", "api_key", body?.id);
  return json({ ok: true });
}
