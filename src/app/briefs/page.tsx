import Link from "next/link";
import { MarketShell, PageHero } from "@/components/market/MarketShell";
import { openBriefs } from "@/lib/marketplace/views";
import { PLATFORMS } from "@/lib/campaign-schema";

export const metadata = { title: "Open UGC briefs" };

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default async function Briefs({ searchParams }: PageProps<"/briefs">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const briefs = await openBriefs({ q: one("q"), platform: one("platform") });
  return (
    <MarketShell>
      <PageHero eyebrow="Open briefs" title="Paid UGC work," accent="funded before you film.">
        Apply at the listed price. The brand pays into escrow before you start, and you&apos;re paid when they approve your video.
      </PageHero>
      <div className="mx-auto max-w-5xl px-5 pb-20">
        <form method="get" role="search" className="relative z-10 -mt-7 flex flex-wrap gap-2 rounded-2xl border border-line bg-surface p-4 shadow-xl shadow-black/5">
          <input name="q" defaultValue={one("q")} placeholder="Product, niche or keyword" className="input min-w-0 flex-1" aria-label="Search briefs" />
          <select name="platform" defaultValue={one("platform")} className="input max-w-[12rem]" aria-label="Platform">
            <option value="">Any platform</option>
            {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
          </select>
          <button className="btn btn-primary rounded-full px-6">Search</button>
        </form>
        {briefs.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-line p-12 text-center">
            <p className="text-lg font-semibold">No open briefs right now.</p>
            <p className="mt-1 text-muted">Make your creator profile now and you can apply as soon as a brand posts one.</p>
            <Link href="/signup?as=creator" className="btn btn-primary mt-5 rounded-full px-5">Create a creator profile</Link>
          </div>
        ) : (
          <ul className="mt-8 space-y-3">
            {briefs.map((b) => (
              <li key={b.id}>
                <Link href={`/briefs/${b.id}`} className="block rounded-2xl border border-line bg-surface p-6 transition hover:-translate-y-0.5 hover:border-ink/30 hover:shadow-xl hover:shadow-black/5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-lg font-semibold">{b.title}</h2>
                    <span className="rounded-full bg-ok/10 px-3 py-1 font-semibold text-ok">{usd(b.priceCents)} <span className="text-sm font-normal text-muted">per video</span></span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{b.brand}</p>
                  <p className="mt-2 line-clamp-2 text-sm">{b.summary}</p>
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span>{b.slots} creator{b.slots === 1 ? "" : "s"} wanted</span>
                    {b.platforms.length > 0 && <span>{b.platforms.join(", ")}</span>}
                    {b.applicationDeadline && <span>Apply by {b.applicationDeadline.slice(0, 10)}</span>}
                    {b.applicants !== null && <span>{b.applicants} applied</span>}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </MarketShell>
  );
}
