import { getAdminCtx, getCreatorCtx, getCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { err } from "@/lib/http";
import { deliveryPath, serveVideo, VIDEO_TYPES } from "@/lib/marketplace/deliveries";

/** Stream an uploaded delivery to the hiring brand, the creator who made it, or a platform admin. */
export async function GET(req: Request, { params }: RouteContext<"/api/deliveries/[app]/[file]">) {
  const { app: applicationId, file } = await params;
  const path = deliveryPath(applicationId, file);
  if (!path) return err("Not found", 404);
  const app = await db.application.findUnique({ where: { id: applicationId }, include: { brief: { select: { organizationId: true } } } });
  if (!app) return err("Not found", 404);
  const [brand, creator, admin] = await Promise.all([getCtx(), getCreatorCtx(), getAdminCtx()]);
  const allowed = brand?.org.id === app.brief.organizationId || (creator && creator.creator.id === app.creatorId) || Boolean(admin);
  if (!allowed) return err("Not found", 404);
  return serveVideo(req, path, VIDEO_TYPES[file.split(".").pop()!] ?? "application/octet-stream");
}
