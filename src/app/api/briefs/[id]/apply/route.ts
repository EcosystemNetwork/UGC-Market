import { getCreatorCtx } from "@/lib/auth";
import { err, readJson, respond } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { applyToBrief } from "@/lib/marketplace/service";

/** A creator applies to an open brief at its listed price. */
export async function POST(req: Request, { params }: RouteContext<"/api/briefs/[id]/apply">) {
  const ctx = await getCreatorCtx();
  if (!ctx) return err("Sign in with a creator account to apply.", 401);
  if (!rateLimit(`apply:${ctx.creator.id}`, 30, 60 * 60 * 1000).ok) return err("Too many applications this hour.", 429);
  const { id } = await params;
  const body = await readJson<{ pitch?: unknown }>(req);
  return respond(await applyToBrief(ctx.creator.id, id, body?.pitch));
}
