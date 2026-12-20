import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { apiCtx, json } from "@/lib/http";
import { isGenerationKind, toGenerationView } from "@/lib/generations";

/**
 * The signed-in user's generations in their organization, newest first.
 * Query: kind=campaign|section|video, status, favorite=1, campaignId, q (title search), cursor, limit (max 100).
 */
export async function GET(req: Request) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind");
  const status = sp.get("status");
  const q = sp.get("q")?.trim().slice(0, 100);
  const campaignId = sp.get("campaignId");
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 30, 1), 100);
  const cursor = sp.get("cursor");

  const where: Prisma.GenerationWhereInput = {
    userId: ctx.user.id,
    organizationId: ctx.org.id,
    deletedAt: null,
    ...(isGenerationKind(kind) ? { kind } : {}),
    ...(status ? { status } : {}),
    ...(sp.get("favorite") === "1" ? { favorite: true } : {}),
    ...(campaignId ? { campaignId } : {}),
    ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
  };
  const rows = await db.generation.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { campaign: { select: { name: true } }, job: { select: { status: true, progress: true, errorMessage: true } } },
  });
  const page = rows.slice(0, limit);
  return json({ generations: page.map(toGenerationView), nextCursor: rows.length > limit ? page[page.length - 1].id : null });
}
