import Link from "next/link";
import { MarketShell, PageHero } from "@/components/market/MarketShell";
import { CreatorCard } from "@/components/market/CreatorCard";
import { searchDirectory } from "@/lib/marketplace/creators";
import { PLATFORMS } from "@/lib/campaign-schema";

export const metadata = { title: "Find UGC creators" };

export default async function Creators({ searchParams }: PageProps<"/creators">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const query = { q: one("q"), niche: one("niche"), platform: one("platform"), type: one("type"), maxRate: one("maxRate"), country: one("country"), verified: one("verified") === "1" };
  const cards = await searchDirectory(query, 120);
  const humans = cards.filter((c) => c.kind === "human").length;

  return (
    <MarketShell>
      <PageHero eyebrow="Creator directory" title="Find the face" accent="that sells it.">
        Real creators and openly-AI roster models. Post a paid brief and they apply; you pay into escrow when you hire and release the money when you approve the video.
      </PageHero>
      <div className="mx-auto max-w-7xl px-5 pb-20">
        <form method="get" className="relative z-10 -mt-7 grid gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xl shadow-black/5 sm:grid-cols-2 lg:grid-cols-6" role="search">
          <input name="q" defaultValue={query.q} placeholder="Name, niche or keyword" className="input lg:col-span-2" aria-label="Search" />
          <select name="type" defaultValue={query.type} className="input" aria-label="Type">
            <option value="">Creators and AI</option>
            <option value="human">Human creators</option>
            <option value="ai">AI models</option>
          </select>
          <select name="platform" defaultValue={query.platform} className="input" aria-label="Platform">
            <option value="">Any platform</option>
            {PLATFORMS.map((p) => <option key={p}>{p}</option>)}
          </select>
          <input name="maxRate" defaultValue={query.maxRate} placeholder="Max $/video" inputMode="decimal" className="input" aria-label="Maximum price per video" />
          <input name="country" defaultValue={query.country} placeholder="City or country" className="input" aria-label="Location" />
          <label className="flex items-center gap-2 text-sm lg:col-span-2">
            <input type="checkbox" name="verified" value="1" defaultChecked={query.verified} /> Verified only
          </label>
          <div className="flex gap-2 lg:col-span-4 lg:justify-end">
            <Link href="/creators" className="btn rounded-full px-5">Reset</Link>
            <button className="btn btn-primary rounded-full px-6">Search</button>
          </div>
        </form>

        <p className="mt-8 text-sm text-muted">
          {cards.length} result{cards.length === 1 ? "" : "s"} · {humans} human, {cards.length - humans} AI
        </p>
        {cards.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-dashed border-line p-12 text-center text-muted">No one matches. Try fewer filters.</p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {cards.map((c) => <CreatorCard key={`${c.kind}:${c.handle}`} c={c} />)}
          </ul>
        )}

        <section className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
          <div className="bg-surface p-8">
            <h2 className="text-xl font-semibold">Are you a creator?</h2>
            <p className="mt-1 text-sm text-muted">Make a free profile, apply to paid briefs and get paid when the brand approves your video.</p>
            <Link href="/signup?as=creator" className="btn btn-primary mt-5 rounded-full px-5">Find work →</Link>
          </div>
          <div className="bg-surface p-8">
            <h2 className="text-xl font-semibold">Using an AI agent?</h2>
            <p className="mt-1 text-sm text-muted">Your agent can search creators and draft briefs over MCP or REST. You approve before anything is posted or paid.</p>
            <Link href="/for-agents" className="btn mt-5 rounded-full px-5">Connect an agent →</Link>
          </div>
        </section>
      </div>
    </MarketShell>
  );
}
