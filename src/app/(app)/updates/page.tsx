import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { UpdatesList } from "@/components/UpdatesList";

export const metadata = { title: "Updates" };

/** The signed-in member's marketplace notifications (the same ones they get by email). */
export default async function Updates() {
  const ctx = await requireCtx();
  const rows = await db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Updates</h1>
      <p className="mt-1 text-muted">New applicants, delivered videos, payments and disputes on your paid briefs.</p>
      <UpdatesList items={rows.map((n) => ({ id: n.id, subject: n.subject, body: n.body, link: n.link, read: Boolean(n.readAt), createdAt: n.createdAt.toISOString() }))} />
    </div>
  );
}
