import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { statusLabel } from "@/lib/campaign-schema";

export const metadata = { title: "Campaigns" };

export default async function Campaigns() {
  const ctx = await requireCtx();
  const campaigns = await db.campaign.findMany({
    where: { organizationId: ctx.org.id },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { sections: true } } },
  });
  return (
    <div className="px-6 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Campaigns</h1>
        <Link href="/campaigns/new" className="btn btn-accent">+ Create campaign</Link>
      </div>
      {campaigns.length === 0 ? (
        <div className="card mt-8 p-10 text-center">
          <p className="font-medium">No campaigns yet.</p>
          <p className="mt-1 text-muted">Your first one takes about ten minutes.</p>
          <Link href="/campaigns/new" className="btn btn-primary mt-5">Create a campaign</Link>
        </div>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3 font-medium">Campaign</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Budget</th>
                <th className="px-5 py-3 font-medium">Creators</th>
                <th className="px-5 py-3 font-medium">Submissions due</th>
                <th className="px-5 py-3 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-paper/60">
                  <td className="px-5 py-3 font-medium">
                    <Link className="hover:underline" href={c._count.sections ? `/campaigns/${c.id}` : `/campaigns/${c.id}/setup`}>{c.name}</Link>
                  </td>
                  <td className="px-5 py-3">{statusLabel(c.status)}</td>
                  <td className="px-5 py-3">{c.budget != null ? `$${c.budget.toLocaleString()}` : "-"}</td>
                  <td className="px-5 py-3">{c.creatorCount ?? "-"}</td>
                  <td className="px-5 py-3">{c.submissionDeadline?.toLocaleDateString() ?? "-"}</td>
                  <td className="px-5 py-3 text-muted">{c.updatedAt.toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
