import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { getUsage } from "@/lib/plans";
import { statusLabel } from "@/lib/campaign-schema";

export const metadata = { title: "Overview" };

const ACTION_LABEL: Record<string, string> = {
  "account.created": "Account created",
  "brand_profile.saved": "Brand profile updated",
  "campaign.created": "Campaign created",
  "campaign.generation_started": "Generation started",
  "campaign.generated": "Campaign generated",
  "campaign.duplicated": "Campaign duplicated",
  "campaign.from_template": "Campaign created from template",
  "campaign.deleted": "Campaign deleted",
  "section.edited": "Section edited",
  "section.approved": "Section approved",
  "section.restored": "Section version restored",
  "template.created": "Template saved",
};

function label(action: string) {
  if (ACTION_LABEL[action]) return ACTION_LABEL[action];
  if (action.startsWith("section.")) return `Section: ${action.slice(8)}`;
  if (action.startsWith("campaign.status.")) return `Status → ${statusLabel(action.slice(16))}`;
  if (action.startsWith("campaign.exported.")) return `Exported (${action.slice(18).toUpperCase()})`;
  return action;
}

export default async function Dashboard() {
  const ctx = await requireCtx();
  const orgId = ctx.org.id;
  const now = new Date();
  const [total, active, deadlines, recent, activity, usage] = await Promise.all([
    db.campaign.count({ where: { organizationId: orgId } }),
    db.campaign.count({ where: { organizationId: orgId, status: { notIn: ["draft", "completed", "cancelled", "archived"] } } }),
    db.campaign.findMany({
      where: { organizationId: orgId, OR: [{ applicationDeadline: { gte: now } }, { submissionDeadline: { gte: now } }], status: { notIn: ["completed", "cancelled", "archived"] } },
      orderBy: { submissionDeadline: "asc" },
      take: 5,
    }),
    db.campaign.findMany({ where: { organizationId: orgId }, orderBy: { updatedAt: "desc" }, take: 5 }),
    db.auditLog.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" }, take: 8 }),
    getUsage(orgId),
  ]);
  const ids = [...new Set(activity.map((a) => a.resourceId).filter(Boolean))] as string[];
  const names = Object.fromEntries((await db.campaign.findMany({ where: { id: { in: ids }, organizationId: orgId }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));

  const stats: [string, string, string?][] = [
    ["Active campaigns", String(active)],
    ["Total campaigns", String(total)],
    ["Generations left", String(usage.generationsLeft), `${usage.generations}/${usage.limits.generationsPerMonth} used this month${usage.credits ? ` + ${usage.credits} credit${usage.credits > 1 ? "s" : ""}` : ""}`],
    ["Plan", usage.limits.name],
  ];

  return (
    <div className="px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Good to see you, {ctx.user.name.split(" ")[0]}</h1>
          <p className="mt-1 text-muted">{ctx.org.name}</p>
        </div>
        <Link href="/campaigns/new" className="btn btn-accent px-5 py-2.5">+ Create a campaign</Link>
      </div>

      <dl className="mt-8 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(([k, v, sub]) => (
          <div key={k} className="bg-surface p-5">
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums">{v}</dd>
            {sub && <dd className="mt-1 text-xs text-muted">{sub}</dd>}
          </div>
        ))}
      </dl>

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <h2 className="font-semibold">Recent campaigns</h2>
          {recent.length === 0 ? (
            <p className="mt-4 text-sm text-muted">Nothing yet. <Link className="underline" href="/campaigns/new">Create your first campaign</Link>.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {recent.map((c) => (
                <li key={c.id} className="flex items-center justify-between py-3 text-sm">
                  <Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  <span className="text-muted">{statusLabel(c.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5">
          <h2 className="font-semibold">Upcoming deadlines</h2>
          {deadlines.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No upcoming deadlines.</p>
          ) : (
            <ul className="mt-3 space-y-3 text-sm">
              {deadlines.map((c) => (
                <li key={c.id}>
                  <Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                  <p className="text-muted">
                    {c.applicationDeadline && c.applicationDeadline >= now ? `Applications close ${c.applicationDeadline.toLocaleDateString()}` : `Submissions due ${c.submissionDeadline?.toLocaleDateString()}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5 lg:col-span-3">
          <h2 className="font-semibold">Recent activity</h2>
          <ul className="mt-3 divide-y divide-line text-sm">
            {activity.map((a) => (
              <li key={a.id} className="flex justify-between gap-4 py-2.5">
                <span>
                  {label(a.action)}
                  {a.resourceId && names[a.resourceId] && <span className="text-muted"> · {names[a.resourceId]}</span>}
                </span>
                <time className="shrink-0 text-muted" dateTime={a.createdAt.toISOString()}>{a.createdAt.toLocaleString()}</time>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="mt-6 text-xs text-muted">Creator applications, pending approvals and spend appear here once the creator marketplace launches.</p>
    </div>
  );
}
