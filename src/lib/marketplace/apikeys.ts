import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

const PREFIX = "ugcm_";
const hash = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

/** Create a key. The full key is returned once and never stored. */
export async function createApiKey(organizationId: string, createdById: string, name: string) {
  const key = PREFIX + crypto.randomBytes(24).toString("base64url");
  const row = await db.apiKey.create({
    data: { organizationId, createdById, name: name.trim().slice(0, 60) || "Agent key", prefix: key.slice(0, PREFIX.length + 6), hash: hash(key) },
  });
  return { id: row.id, key, prefix: row.prefix, name: row.name };
}

export type AgentCtx = { orgId: string; keyId: string };

/** Authenticate an agent request from `Authorization: Bearer <key>` or `X-API-Key`. */
export async function agentFromRequest(req: Request): Promise<AgentCtx | { error: string; status: number }> {
  const auth = req.headers.get("authorization");
  const key = (auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7) : req.headers.get("x-api-key"))?.trim();
  if (!key || !key.startsWith(PREFIX)) return { error: "Send your API key as 'Authorization: Bearer ugcm_…'. Create one under Settings → Agent access.", status: 401 };
  const row = await db.apiKey.findUnique({ where: { hash: hash(key) } });
  if (!row || row.revokedAt) return { error: "This API key is invalid or revoked.", status: 401 };
  if (!rateLimit(`apikey:${row.id}`, 120, 60_000).ok) return { error: "Rate limit: 120 requests a minute per key.", status: 429 };
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  }
  return { orgId: row.organizationId, keyId: row.id };
}
