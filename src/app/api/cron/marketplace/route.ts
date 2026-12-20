import crypto from "node:crypto";
import { err, json } from "@/lib/http";
import { sweepOverdueReviews } from "@/lib/marketplace/service";

/**
 * Scheduled maintenance: approve delivered videos whose review window has passed.
 * Call hourly with `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this header).
 */
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return err("CRON_SECRET is not set", 501);
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return err("Unauthorized", 401);
  return json({ autoApproved: await sweepOverdueReviews() });
}

export const GET = run;
export const POST = run;
