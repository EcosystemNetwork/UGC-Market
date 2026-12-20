import { db } from "./db";

export async function audit(
  organizationId: string,
  actorId: string | null,
  action: string,
  resourceType: string,
  resourceId?: string,
) {
  await db.auditLog.create({ data: { organizationId, actorId, action, resourceType, resourceId } });
}
