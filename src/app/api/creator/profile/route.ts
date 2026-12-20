import { getCreatorCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { err, json, readJson } from "@/lib/http";
import { parseProfile } from "@/lib/marketplace/creators";
import type { Prisma } from "@prisma/client";

export async function PUT(req: Request) {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Not signed in as a creator", 401);
  const parsed = parseProfile(await readJson(req));
  if ("error" in parsed) return err(parsed.error);
  await db.creatorProfile.update({ where: { id: ctx.creator.id }, data: parsed.data as Prisma.CreatorProfileUpdateInput });
  return json({ ok: true });
}
