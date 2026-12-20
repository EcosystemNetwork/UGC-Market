import { db } from "@/lib/db";
import { createSession, verifyPassword } from "@/lib/auth";
import { err, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const body = await readJson<{ email?: string; password?: string }>(req);
  const email = body?.email?.trim().toLowerCase() ?? "";
  if (!rateLimit(`signin:${email}`, 8, 15 * 60 * 1000).ok) return err("Too many attempts. Wait 15 minutes and try again.", 429);
  const user = email ? await db.user.findUnique({ where: { email }, include: { creatorProfile: { select: { id: true } } } }) : null;
  if (!user || !(await verifyPassword(body?.password ?? "", user.passwordHash))) return err("Email or password is incorrect.", 401);
  await createSession(user.id);
  return json({ ok: true, next: user.creatorProfile ? "/creator" : "/dashboard" });
}
