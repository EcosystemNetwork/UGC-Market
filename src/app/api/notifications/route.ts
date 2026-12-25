import { getCreatorCtx, getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { err, json, readJson } from "@/lib/http";
import { publishUnread } from "@/lib/live";

/** Mark the signed-in user's notifications read: one ({ id }) or every unread one ({ all: true }). */
export async function POST(req: Request) {
  const user = ((await getCtx()) ?? (await getCreatorCtx()))?.user;
  if (!user) return err("Not signed in", 401);
  const body = await readJson<{ id?: unknown; all?: unknown }>(req);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id && body?.all !== true) return err("Send an id, or all: true.");
  const { count } = await db.notification.updateMany({ where: { userId: user.id, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  if (count) publishUnread(user.id);
  return json({ ok: true, marked: count });
}
