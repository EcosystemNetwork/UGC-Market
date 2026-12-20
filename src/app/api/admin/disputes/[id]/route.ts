import { getAdminCtx } from "@/lib/auth";
import { err, readJson, respond } from "@/lib/http";
import { resolveDispute } from "@/lib/marketplace/service";

/** { outcome: "release" | "refund", note } — platform admins only. */
export async function POST(req: Request, { params }: RouteContext<"/api/admin/disputes/[id]">) {
  const admin = await getAdminCtx();
  if (!admin) return err("Not found", 404);
  const { id } = await params;
  const body = await readJson<{ outcome?: unknown; note?: unknown }>(req);
  return respond(await resolveDispute(admin.user.id, id, body?.outcome, body?.note));
}
