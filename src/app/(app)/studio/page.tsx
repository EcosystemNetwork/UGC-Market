import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { StudioHome } from "@/components/studio/StudioHome";

export const metadata = { title: "Studio" };

/** Template gallery: browse UGC video formats, then open one in a campaign's Studio. */
export default async function StudioIndex() {
  const ctx = await requireCtx();
  const campaigns = await db.campaign.findMany({
    where: { organizationId: ctx.org.id },
    orderBy: { updatedAt: "desc" },
    take: 8,
    select: { id: true, name: true, updatedAt: true },
  });
  return (
    <StudioHome
      campaigns={campaigns.map((c) => ({ id: c.id, name: c.name, updatedAt: c.updatedAt.toISOString() }))}
    />
  );
}
