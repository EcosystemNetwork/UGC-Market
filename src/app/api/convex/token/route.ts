import { convexUrl, memberToken } from "@/lib/convex-auth";
import { apiCtx, err, json } from "@/lib/http";

/** A short-lived token that lets this browser subscribe to its own organization's live data in Convex. */
export async function GET() {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  if (!convexUrl()) return err("Live updates aren't set up", 404);
  return json({ token: await memberToken(ctx) });
}
