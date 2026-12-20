import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { MarketShell } from "@/components/market/MarketShell";
import { jsonStrings, styleLabel, MODEL_STYLE_KEYS } from "@/lib/models";

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default async function CreatorProfilePage({ params }: PageProps<"/creators/[handle]">) {
  const { handle } = await params;
  const human = await db.creatorProfile.findUnique({ where: { handle } });
  const model = human ? null : await db.ugcModel.findFirst({ where: { slug: handle, isCore: true, status: "active" }, include: { styles: { where: { status: "ready" } } } });
  if (!human && !model) notFound();

  if (human) {
    const done = await db.application.count({ where: { creatorId: human.id, hireStatus: "released" } });
    const facts: [string, string][] = [
      ["Price", `${usd(human.rateCents)} per video`],
      ["Location", [human.location, human.country].filter(Boolean).join(", ") + (human.remote ? " · remote" : "") || "-"],
      ["Platforms", jsonStrings(human.platforms).join(", ") || "-"],
      ["Languages", jsonStrings(human.languages).join(", ") || "-"],
      ["Completed hires", String(done)],
      ["Rating", human.ratingCount ? `★ ${(human.ratingSum / human.ratingCount).toFixed(1)} (${human.ratingCount})` : "No ratings yet"],
    ];
    return (
      <MarketShell>
        <div className="mx-auto max-w-4xl px-5 py-10">
          <Link href="/creators" className="text-sm text-muted hover:text-ink">← All creators</Link>
          <div className="mt-4 flex flex-wrap items-start gap-6">
            {human.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- creator-supplied image URL
              <img src={human.avatarUrl} alt="" className="h-32 w-28 rounded-lg object-cover object-top" />
            ) : (
              <div className="grid h-32 w-28 place-items-center rounded-lg bg-black/5 text-3xl font-semibold text-muted">{human.displayName.slice(0, 1)}</div>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight">{human.displayName}</h1>
              {human.headline && <p className="mt-1 text-muted">{human.headline}</p>}
              <p className="mt-2 flex flex-wrap gap-3 text-sm">
                {human.verifiedAt ? <span className="text-ok">✓ Payout identity verified</span> : <span className="text-muted">Not verified yet</span>}
                <span className="text-muted">{human.acceptingWork ? "Taking work" : "Not taking work"}</span>
              </p>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="bg-surface px-4 py-3">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="mt-0.5 text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {human.bio && <p className="mt-6 whitespace-pre-line leading-relaxed">{human.bio}</p>}
          {jsonStrings(human.niches).length > 0 && <p className="mt-4 text-sm"><span className="text-muted">Niches: </span>{jsonStrings(human.niches).join(", ")}</p>}
          {jsonStrings(human.portfolio).length > 0 && (
            <div className="mt-6">
              <h2 className="font-semibold">Portfolio</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {jsonStrings(human.portfolio).map((u) => (
                  <li key={u}><a href={u} target="_blank" rel="noreferrer noopener nofollow" className="underline">{u.replace(/^https:\/\//, "")}</a></li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-10 text-sm text-muted">
            To hire {human.displayName}, <Link href="/signup" className="underline">post a paid brief</Link>; creators apply to briefs that fit them.
          </p>
        </div>
      </MarketShell>
    );
  }

  const m = model!;
  const styles = [...m.styles].sort((a, b) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never));
  return (
    <MarketShell>
      <div className="mx-auto max-w-4xl px-5 py-10">
        <Link href="/creators?type=ai" className="text-sm text-muted hover:text-ink">← AI models</Link>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">{m.name}</h1>
        <p className="mt-1 text-sm"><span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">AI model</span> <span className="text-muted">An original, openly-AI character. Every video carries an “AI-generated” label.</span></p>
        <p className="mt-4 leading-relaxed">{m.bio}</p>
        <p className="mt-3 text-sm"><span className="text-muted">Best for: </span>{jsonStrings(m.niches).join(", ")}</p>
        <p className="mt-1 text-sm"><span className="text-muted">Platforms: </span>{jsonStrings(m.platforms).join(", ")}</p>
        <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {styles.filter((s) => s.previewUrl).map((s) => (
            <li key={s.style}>
              {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
              <img src={s.previewUrl!} alt={`${m.name}, ${styleLabel(s.style)}`} loading="lazy" className="aspect-[4/5] w-full rounded-lg object-cover object-top" />
              <p className="mt-1 text-center text-xs text-muted">{styleLabel(s.style)}</p>
            </li>
          ))}
        </ul>
        <p className="mt-10 text-sm text-muted">
          AI models apply to briefs that fit them, and their videos are ready in minutes. <Link href="/signup" className="underline">Post a brief</Link>.
        </p>
      </div>
    </MarketShell>
  );
}
