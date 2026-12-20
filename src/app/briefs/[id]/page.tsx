import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCreatorCtx } from "@/lib/auth";
import { MarketShell } from "@/components/market/MarketShell";
import { ApplyForm } from "@/components/market/ApplyForm";
import { publicBrief } from "@/lib/marketplace/views";

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default async function BriefPage({ params }: PageProps<"/briefs/[id]">) {
  const { id } = await params;
  const row = await db.brief.findUnique({ where: { id }, include: { organization: { select: { name: true } } } });
  if (!row || row.status === "draft" || row.status === "pending_approval") notFound();
  const b = publicBrief(row);
  const creator = await getCreatorCtx();
  const mine = creator ? await db.application.findUnique({ where: { briefId_creatorId: { briefId: b.id, creatorId: creator.creator.id } } }) : null;

  return (
    <MarketShell>
      <div className="mx-auto max-w-3xl px-5 py-10">
        <Link href="/briefs" className="text-sm text-muted hover:text-ink">← Open briefs</Link>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">{b.title}</h1>
        <p className="mt-1 text-muted">{b.brand}</p>
        <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
          {[
            ["You get", `${usd(b.priceCents)} per video`],
            ["Creators wanted", String(b.slots)],
            ["Apply by", b.applicationDeadline?.slice(0, 10) ?? "Open"],
            ["Videos due", b.submissionDeadline?.slice(0, 10) ?? "Agreed on hire"],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3">
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="mt-0.5 text-sm font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 whitespace-pre-line leading-relaxed">{b.summary}</p>
        {b.deliverables.length > 0 && (
          <>
            <h2 className="mt-6 font-semibold">Deliverables</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{b.deliverables.map((d) => <li key={d}>{d}</li>)}</ul>
          </>
        )}
        {b.platforms.length > 0 && <p className="mt-4 text-sm"><span className="text-muted">Platforms: </span>{b.platforms.join(", ")}</p>}

        <section className="card mt-8 p-5">
          {b.status !== "open" || b.openTo === "ai" ? (
            <p className="text-sm text-muted">This brief isn&apos;t taking applications from creators.</p>
          ) : mine && mine.status !== "withdrawn" ? (
            <p className="text-sm">
              You applied. Track it in <Link href="/creator" className="underline">My work</Link>.
            </p>
          ) : creator ? (
            <ApplyForm briefId={b.id} price={usd(b.priceCents)} />
          ) : (
            <div className="text-sm">
              <p>Creators apply at the listed price. The brand pays into escrow before you start, and you&apos;re paid when they approve your video.</p>
              <div className="mt-3 flex gap-2">
                <Link href={`/signup?as=creator`} className="btn btn-primary">Create a creator profile</Link>
                <Link href={`/signin?as=creator`} className="btn">Sign in</Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </MarketShell>
  );
}
