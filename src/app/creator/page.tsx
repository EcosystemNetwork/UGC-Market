import Link from "next/link";
import { requireCreator } from "@/lib/auth";
import { db } from "@/lib/db";
import { jsonStrings } from "@/lib/models";
import { HIRE_LABELS } from "@/lib/marketplace/fees";
import { paymentsMode } from "@/lib/marketplace/stripe";
import { reviewDeadline, sweepOverdueReviews } from "@/lib/marketplace/service";
import { MarketShell } from "@/components/market/MarketShell";
import { CreatorProfileForm } from "@/components/market/CreatorProfileForm";
import { CreatorWork, type WorkItem } from "@/components/market/CreatorWork";
import { PayoutsButton } from "@/components/market/PayoutsButton";

export const metadata = { title: "My work" };

export default async function CreatorHome() {
  const ctx = await requireCreator();
  await sweepOverdueReviews({ creatorId: ctx.creator.id });
  const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: ctx.creator.id } });
  const updates = await db.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 8 });
  const apps = await db.application.findMany({
    where: { creatorId: p.id },
    orderBy: { updatedAt: "desc" },
    include: { brief: { include: { organization: { select: { name: true } } } }, submissions: { orderBy: { createdAt: "asc" } } },
  });
  const work: WorkItem[] = apps.map((a) => ({
    id: a.id,
    briefId: a.briefId,
    title: a.brief.title,
    brand: a.brief.organization.name,
    amountCents: a.amountCents,
    status: a.status,
    hireStatus: a.hireStatus,
    hireLabel: a.hireStatus ? HIRE_LABELS[a.hireStatus] ?? a.hireStatus : null,
    due: a.brief.submissionDeadline?.toISOString().slice(0, 10) ?? null,
    reviewBy: a.hireStatus === "submitted" && a.submissions.length ? reviewDeadline(a.submissions[a.submissions.length - 1].createdAt).toISOString() : null,
    disputeResolution: a.disputeResolution,
    disputeNote: a.disputeNote,
    submissions: a.submissions.map((s) => ({ id: s.id, videoUrl: s.videoUrl, decision: s.decision, feedback: s.feedback })),
  }));
  const earned = apps.filter((a) => a.hireStatus === "released").reduce((s, a) => s + a.amountCents, 0);
  const pending = apps.filter((a) => a.hireStatus && ["funded", "submitted", "revision_requested", "approved"].includes(a.hireStatus)).reduce((s, a) => s + a.amountCents, 0);
  const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const mode = paymentsMode();

  return (
    <MarketShell>
      <div className="mx-auto max-w-5xl px-5 py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Hi, {p.displayName}</h1>
          <div className="flex gap-2 text-sm">
            <Link href={`/creators/${p.handle}`} className="btn btn-sm">View public profile</Link>
            <Link href="/briefs" className="btn btn-primary btn-sm">Find briefs</Link>
            <form action="/api/auth/signout" method="post"><button className="btn btn-ghost btn-sm">Sign out</button></form>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line">
          {[["Paid out", usd(earned)], ["In escrow for you", usd(pending)], ["Applications", String(apps.length)]].map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="mt-0.5 text-lg font-semibold">{v}</dd>
            </div>
          ))}
        </dl>

        <section className="card mt-6 flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="text-sm">
            <h2 className="font-semibold">Payouts</h2>
            <p className="text-muted">
              {p.payoutsEnabled
                ? "Connected. Approved videos are paid to your bank in USD."
                : "Connect a bank account through Stripe to get paid. Approved videos wait for you until you do."}
              {mode === "simulated" && " (Test mode: no real money moves.)"}
            </p>
          </div>
          {!p.payoutsEnabled && <PayoutsButton disabled={mode === "off"} />}
        </section>

        {updates.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-semibold">Updates</h2>
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-surface text-sm">
              {updates.map((n) => (
                <li key={n.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                  <span>{n.subject}</span>
                  <span className="text-xs text-muted">{n.createdAt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <h2 className="mt-10 text-lg font-semibold">My work</h2>
        <CreatorWork items={work} />

        <h2 className="mt-10 text-lg font-semibold">Profile</h2>
        <p className="mt-1 text-sm text-muted">Brands see this in the creator directory and next to your applications.</p>
        <CreatorProfileForm
          initial={{
            displayName: p.displayName,
            headline: p.headline,
            bio: p.bio,
            location: p.location,
            country: p.country,
            remote: p.remote,
            niches: jsonStrings(p.niches).join(", "),
            platforms: jsonStrings(p.platforms),
            languages: jsonStrings(p.languages).join(", "),
            portfolio: jsonStrings(p.portfolio).join("\n"),
            avatarUrl: p.avatarUrl ?? "",
            rate: String(p.rateCents / 100),
            acceptingWork: p.acceptingWork,
          }}
        />
      </div>
    </MarketShell>
  );
}
