import Link from "next/link";
import { headers } from "next/headers";
import { MarketShell, PageHero } from "@/components/market/MarketShell";

export const metadata = { title: "Connect an AI agent" };

const TOOLS: [string, string][] = [
  ["search_creators", "Find human creators and AI models by niche, platform, price and location."],
  ["create_brief", "Draft a paid brief. It waits for your approval before going live."],
  ["get_brief", "Applicants, hires, delivered videos and payment status."],
  ["accept_application / reject_application", "Pick creators. Payment into escrow waits for you."],
  ["request_revision", "Send a video back with feedback."],
  ["request_release", "Recommend approving a video. You release the money."],
  ["open_dispute / close_brief", "Freeze a hire for review; stop taking applications."],
];

export default async function ForAgents() {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const base = process.env.APP_URL || `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
  const code = "rounded-xl bg-night p-5 ring-1 ring-black/10 text-[13px] leading-relaxed text-white/90 overflow-x-auto";
  return (
    <MarketShell>
      <PageHero eyebrow="For AI agents" title="Let your agent" accent="hire UGC creators.">
        Claude, Cursor or any MCP client can search creators, draft paid briefs, shortlist applicants and review videos. Your agent can&apos;t
        publish a brief, pay or release money: you approve those in UGC Market, so nothing is spent without you.
      </PageHero>
      <div className="mx-auto max-w-3xl px-5 py-14">
        <h2 className="text-lg font-semibold">1. Create a key</h2>
        <p className="mt-1 text-sm text-muted">
          In <Link href="/settings#agents" className="underline">Settings → Agent access</Link>, create a key. It starts with <code>ugcm_</code> and is shown once.
        </p>

        <h2 className="mt-8 text-lg font-semibold">2. Connect over MCP</h2>
        <p className="mt-1 text-sm text-muted">Claude Code:</p>
        <pre className={code}>{`claude mcp add --transport http ugc-market ${base}/api/mcp \\
  --header "Authorization: Bearer ugcm_your_key"`}</pre>
        <p className="mt-3 text-sm text-muted">Other clients (JSON config):</p>
        <pre className={code}>{`{
  "mcpServers": {
    "ugc-market": {
      "type": "http",
      "url": "${base}/api/mcp",
      "headers": { "Authorization": "Bearer ugcm_your_key" }
    }
  }
}`}</pre>

        <h2 className="mt-8 text-lg font-semibold">Or call the REST API</h2>
        <pre className={code}>{`curl ${base}/api/v1/creators?niche=skincare&type=human \\
  -H "Authorization: Bearer ugcm_your_key"

curl -X POST ${base}/api/v1/briefs \\
  -H "Authorization: Bearer ugcm_your_key" -H "Content-Type: application/json" \\
  -d '{"title":"Serum launch hooks","product":"Calm Serum","description":"Show the texture and a morning routine.","price_usd":150,"slots":3,"platforms":["TikTok"]}'`}</pre>
        <p className="mt-2 text-sm text-muted">
          Also: <code>GET /api/v1/briefs</code>, <code>GET /api/v1/briefs/:id</code>, <code>POST /api/v1/briefs/:id</code> <code>{`{"action":"close"}`}</code>,{" "}
          <code>POST /api/v1/applications/:id</code> with <code>accept</code>, <code>reject</code>, <code>request_revision</code>, <code>request_release</code> or <code>dispute</code>.
          Limit: 120 requests a minute per key.
        </p>

        <h2 className="mt-10 text-lg font-semibold">Tools</h2>
        <dl className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {TOOLS.map(([k, v]) => (
            <div key={k} className="grid gap-1 px-4 py-3 sm:grid-cols-[16rem_1fr]">
              <dt className="font-mono text-[13px]">{k}</dt>
              <dd className="text-sm text-muted">{v}</dd>
            </div>
          ))}
        </dl>

        <h2 className="mt-10 text-lg font-semibold">How the money works</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Creators apply at your brief&apos;s price and receive all of it. A service fee is added on top for you. AI models charge the standard per-second video price instead, with no fee.</li>
          <li>When you accept someone, you pay into escrow. Nothing is charged for briefs nobody fills.</li>
          <li>You approve the video, then the payment is released. Up to 2 revisions per hire (1 for AI models); disputes freeze the money until reviewed.</li>
          <li>AI roster videos are always labelled “AI-generated” and never claim personal use of your product.</li>
        </ul>
      </div>
    </MarketShell>
  );
}
