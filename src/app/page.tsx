import Link from "next/link";
import { getCtx } from "@/lib/auth";
import { AI_HIRE_CENTS, AI_HIRE_SECONDS, CENTS_PER_SECOND, dollars, formatSeconds, PLAN_IDS, PLANS, SECOND_PACKS } from "@/lib/pricing";
import { feeBps } from "@/lib/marketplace/fees";
import { CORE_ROSTER_SIZE } from "@/lib/models";
import { getShowcase, type ShowcaseCreator } from "@/lib/showcase";
import { SiteHeader } from "@/components/marketing/SiteHeader";
import { SiteFooter } from "@/components/marketing/SiteFooter";
import { PhoneAd } from "@/components/marketing/PhoneAd";

// Captions present the product; AI presenters never claim personal use or results (FTC 16 CFR 465).
const HERO_ADS = [
  { rank: 11, caption: "The 2-minute timer, explained", product: "Sonic toothbrush" },
  { rank: 14, caption: "3 fits, one pair of runners", product: "Trail runner" },
  { rank: 13, caption: "One dress, three ways to wear it", product: "Wrap midi dress" },
];

const STEPS = [
  ["Brief us in five minutes", "Product, audience, budget and the feel you want. Your brand profile prefills the rest."],
  ["Cast your creators", "Pick from the roster, take our AI match, or let creators who fit your niche put themselves forward."],
  ["We produce the ads", "Strategy, hooks, scripts and shot lists become finished vertical videos with captions and your product on screen."],
  ["Review, approve, run", "Request changes by section, approve what works and download files ready for TikTok, Reels and Shorts."],
];

const DELIVERABLES: { title: string; body: string; wide?: boolean }[] = [
  { title: "Finished video ads", body: "Vertical MP4s with burned-in captions, product overlay, end card and the AI label, cut to ad length.", wide: true },
  { title: "Five creative angles", body: "Distinct formats and emotional hooks, each built to land in the first two seconds." },
  { title: "Scene-by-scene scripts", body: "Dialogue, voiceover, on-screen text and product placement for every shot." },
  { title: "Campaign strategy", body: "Audience, pain points, core message and a plan for each platform." },
  { title: "Shot lists & specs", body: "Framing notes, lengths, ratios and revision rounds, written down before production starts." },
  { title: "Compliance check", body: "Scored review that flags unsupported claims and missing disclosures before anything ships.", wide: true },
];

const TRUST = [
  ["Openly AI, always", "Every video carries a visible AI-generated label. We never pass a character off as a real customer."],
  ["No fake testimonials", "Presenters show and explain your product. They don't claim to have used it or promise results, in line with the FTC rule on fake reviews."],
  ["Claims you can back up", "Scripts are checked for health, money and performance claims your evidence doesn't support."],
  ["Usage rights in writing", "Every package spells out where, how long and in which formats you can run the content."],
];

const FAQ = [
  ["Are the creators real people?", "Not the ones on our roster. Each is an original AI character with a consistent face, voice and personality, and their videos are always labelled as AI-generated. If you want real people, post a paid brief and human creators can apply. Every applicant is marked as human or AI."],
  ["Can the ads say the creator loves my product?", "No. A testimonial from someone who doesn't exist is deceptive, so our presenters demonstrate, explain and compare. Your real customer reviews can still appear on screen, attributed to the customer."],
  ["Which platforms are the videos made for?", "TikTok, Instagram Reels and YouTube Shorts in 9:16 by default, with square and landscape cuts for feeds and YouTube."],
  ["What does one creator in four styles mean?", "Each creator is one persona available as human-realistic, cartoon, anime and 3D-animated, so the same face can front a performance ad and a playful brand spot."],
  ["Can I edit before anything is produced?", "Yes. Every section of the campaign (strategy, concepts, scripts, shots) is editable by hand or with AI, and versioned so you can roll back."],
  ["Do I need a card to try it?", `No. The free plan includes ${PLANS.free.generationsPerMonth} complete campaigns a month and unlimited free video previews. Finished video comes with paid plans or costs up to ${dollars(CENTS_PER_SECOND)} a second.`],
];

export default async function Home() {
  const [ctx, { creators, total }] = await Promise.all([getCtx(), getShowcase()]);
  const start = ctx ? "/campaigns/new" : "/signup";
  const browse = ctx ? "/models" : "/signup";
  const live = total || CORE_ROSTER_SIZE;
  const byRank = (r: number) => creators.find((c) => c.rank === r);
  const distinctLooks = (c?: ShowcaseCreator) => Boolean(c && new Set(c.looks.map((l) => l.url)).size >= 4);
  const hero = HERO_ADS.map((a, i) => byRank(a.rank) ?? creators[i]);
  // Ranks 11+ are on-set UGC shots with product in hand; earlier ranks are studio portraits.
  const onSet = creators.filter((c) => c.rank >= 11);
  const featured = (onSet.length >= 8 ? onSet : creators).slice(0, 8);
  const fourLook = [byRank(12), ...creators].find(distinctLooks);
  const half = Math.ceil(creators.length / 2);
  const rows = [creators.slice(0, half), creators.slice(half)];

  return (
    <>
      <SiteHeader signedIn={Boolean(ctx)} />
      <main id="main">
        {/* HERO */}
        <section className="grain relative overflow-hidden bg-night text-white">
          <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-16 md:pt-24 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/75">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px] shadow-emerald-400" />
                {live} creators on the roster, ready to book
              </p>
              <h1 className="mt-6 text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl xl:text-[5.2rem]">
                UGC ads that sell,{" "}
                <span className="display italic text-accent">made for you.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/70">
                Brief us once. Our roster of {CORE_ROSTER_SIZE} AI creators turns it into finished, captioned, licensed video ads for TikTok, Reels and Shorts, without hunting creators or waiting on shipping.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href={start} className="btn-glow">Start a campaign <span aria-hidden>→</span></Link>
                <Link href="#creators" className="btn-glass">Meet the creators</Link>
              </div>
              <p className="mt-5 text-sm text-white/50">
                Free to start. {PLANS.free.generationsPerMonth} campaigns a month, no card needed.
              </p>
            </div>

            <div className="relative mx-auto grid w-full max-w-[260px] grid-cols-1 items-center gap-4 sm:max-w-xl sm:grid-cols-3 lg:max-w-none">
              {HERO_ADS.map((ad, i) => (
                <PhoneAd
                  key={ad.product}
                  src={hero[i]?.portrait}
                  name={hero[i]?.name.replace(/".*?"\s*/, "").split(" ")[0] ?? "Creator"}
                  caption={ad.caption}
                  product={ad.product}
                  className={i === 1 ? "z-10 sm:scale-110" : "hidden translate-y-6 opacity-90 sm:block"}
                />
              ))}
            </div>
          </div>

          {/* FACT STRIP */}
          <div className="border-t border-white/10">
            <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-px px-5 md:grid-cols-4">
              {[
                [String(CORE_ROSTER_SIZE), "curated AI creators"],
                ["4", "looks per creator"],
                ["9:16 · 1:1 · 16:9", "cuts for every placement"],
                ["100%", "AI-labelled and licensed"],
              ].map(([v, l]) => (
                <div key={l} className="py-7">
                  <dt className="sr-only">{l}</dt>
                  <dd className="text-2xl font-semibold tracking-tight md:text-3xl">{v}</dd>
                  <dd className="mt-1 text-sm text-white/55">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ROSTER MARQUEE */}
        {creators.length > 0 && (
          <section aria-label="Creator roster" className="overflow-hidden border-b border-line bg-surface py-10">
            <div className="space-y-4 [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
              {rows.map((row, r) => (
                <ul key={r} className={`flex w-max gap-4 ${r ? "animate-marquee-rev" : "animate-marquee"}`}>
                  {[...row, ...row].map((c, i) => (
                    <li key={`${c.slug}-${i}`} aria-hidden={i >= row.length} className="flex items-center gap-3 rounded-full border border-line bg-paper py-1.5 pl-1.5 pr-5">
                      {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                      <img src={c.portrait} alt="" loading="lazy" className="h-10 w-10 rounded-full object-cover object-top" />
                      <span className="whitespace-nowrap text-sm">
                        <span className="font-medium">{c.name}</span>
                        {c.niches[0] && <span className="text-muted"> · {c.niches[0]}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </section>
        )}

        {/* HOW IT WORKS */}
        <section id="how" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-24">
          <div className="grid gap-6 md:grid-cols-[1fr_1.3fr] md:items-end">
            <div>
              <p className="eyebrow">How it works</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">
                From brief to <span className="display italic">running ads</span>, without the agency.
              </h2>
            </div>
            <p className="text-lg text-muted md:pb-2">
              No sourcing, no product shipping, no chasing deliverables. You decide what the ads say. We handle casting, scripting and production.
            </p>
          </div>
          <ol className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="card relative overflow-hidden p-7 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-black/5">
                <span className="display text-6xl leading-none text-accent/90">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-6 text-lg font-semibold">{t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* CREATORS */}
        <section id="creators" className="scroll-mt-16 border-y border-line bg-surface">
          <div className="mx-auto max-w-7xl px-5 py-24">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <p className="eyebrow">The roster</p>
                <h2 className="mt-3 max-w-3xl text-balance text-4xl font-semibold tracking-tight md:text-5xl">
                  {live} creators. <span className="display italic">Every niche you sell in.</span>
                </h2>
                <p className="mt-4 max-w-xl text-lg text-muted">
                  Beauty, fitness, tech, home, pets, finance, gaming and more. Each creator has a fixed face, voice and personality, so your audience sees the same person in every ad.
                </p>
              </div>
              <Link href={browse} className="btn btn-primary rounded-full px-5 py-3">Browse all {live} creators →</Link>
            </div>

            {featured.length > 0 ? (
              <ul className="mt-12 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                {featured.map((c) => <CreatorCard key={c.slug} c={c} />)}
              </ul>
            ) : (
              <p className="mt-12 rounded-xl border border-dashed border-line p-10 text-center text-muted">The roster preview loads once creators are imported.</p>
            )}
          </div>
        </section>

        {/* FOUR LOOKS */}
        {fourLook && (
          <section className="grain bg-night text-white">
            <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 lg:grid-cols-[1fr_1.6fr] lg:items-center">
              <div>
                <p className="eyebrow-dark">One creator, four looks</p>
                <h2 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">
                  Same face. <span className="display italic text-accent">Any format.</span>
                </h2>
                <p className="mt-5 text-lg leading-relaxed text-white/65">
                  Run {fourLook.name} as a lifelike presenter in performance ads, then as a cartoon, anime or 3D character for playful brand spots, with one consistent identity across all of them.
                </p>
              </div>
              <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {fourLook.looks.slice(0, 4).map((l, i) => (
                  <li key={l.style} className={i % 2 ? "sm:translate-y-8" : ""}>
                    <div className="overflow-hidden rounded-2xl ring-1 ring-white/15">
                      {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                      <img src={l.url} alt={`${fourLook.name}, ${l.label}`} loading="lazy" className="aspect-[3/4] w-full object-cover object-top transition duration-500 hover:scale-105" />
                    </div>
                    <p className="mt-2 text-sm text-white/60">{l.label}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {/* DELIVERABLES */}
        <section id="deliverables" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-24">
          <p className="eyebrow">What you get</p>
          <h2 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight md:text-5xl">
            Everything a campaign needs, <span className="display italic">delivered.</span>
          </h2>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {DELIVERABLES.map((d, i) => (
              <div
                key={d.title}
                className={`rounded-2xl border p-8 ${d.wide ? "md:col-span-2" : ""} ${i === 0 ? "border-night bg-night text-white" : "border-line bg-surface"}`}
              >
                <h3 className={`text-xl font-semibold ${i === 0 ? "text-white" : ""}`}>{d.title}</h3>
                <p className={`mt-3 max-w-lg leading-relaxed ${i === 0 ? "text-white/65" : "text-muted"}`}>{d.body}</p>
                {i === 0 && (
                  <div className="mt-8 flex flex-wrap gap-2 text-xs">
                    {["MP4 · H.264", "9:16 / 1:1 / 16:9", "Burned-in captions", "Product overlay", "End card + CTA", "AI label"].map((t) => (
                      <span key={t} className="rounded-full border border-white/15 px-3 py-1 text-white/75">{t}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* TRUST */}
        <section id="trust" className="scroll-mt-16 border-y border-line bg-surface">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <p className="eyebrow">Trust & compliance</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">
                Compliance built in, <span className="display italic">not bolted on.</span>
              </h2>
              <p className="mt-5 text-lg text-muted">
                AI creators are only an asset if the ads are honest. We build disclosure and claims checks into every package, so your own review starts from a cleaner draft.
              </p>
            </div>
            <ul className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
              {TRUST.map(([t, d]) => (
                <li key={t} className="bg-surface p-7">
                  <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-ok/10 text-ok">✓</span>
                  <h3 className="mt-4 font-semibold">{t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{d}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* PRICING */}
        <section id="pricing" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-24">
          <div className="text-center">
            <p className="eyebrow">Pricing</p>
            <h2 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">
              Start free. <span className="display italic">Scale when it pays.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-lg text-muted">Finished video is priced by the second, from a 15-second ad to a 20-minute explainer. Cancel any time.</p>
          </div>
          <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PLAN_IDS.map((id) => {
              const p = PLANS[id];
              const hot = id === "growth";
              return (
                <div key={id} className={`relative flex flex-col rounded-2xl border p-7 ${hot ? "border-night bg-night text-white shadow-2xl shadow-black/20 lg:-my-4 lg:py-11" : "border-line bg-surface"}`}>
                  {hot && <span className="absolute -top-3 left-7 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-white">For regular posting</span>}
                  <h3 className="font-semibold">{p.name}</h3>
                  <p className="mt-4 flex items-baseline gap-1">
                    <span className="text-5xl font-semibold tracking-tight">${p.price}</span>
                    <span className={hot ? "text-white/55" : "text-muted"}>/mo</span>
                  </p>
                  <p className={`mt-2 text-sm font-medium ${hot ? "text-accent" : "text-ink"}`}>
                    {p.secondsPerMonth ? `${formatSeconds(p.secondsPerMonth)} of finished video / month` : "Pay as you go for finished video"}
                  </p>
                  <ul className={`mt-6 flex-1 space-y-2.5 text-sm ${hot ? "text-white/70" : "text-muted"}`}>
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2"><span aria-hidden className="text-accent">✓</span>{f}</li>
                    ))}
                  </ul>
                  <Link
                    href={start}
                    className={`mt-8 inline-flex justify-center rounded-full px-5 py-3 text-sm font-semibold transition ${hot ? "bg-accent text-white hover:brightness-105" : "border border-line hover:border-ink"}`}
                  >
                    {p.price === 0 ? "Start free" : `Choose ${p.name}`}
                  </Link>
                </div>
              );
            })}
          </div>
          <div className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-line bg-surface p-7">
              <h3 className="font-semibold">Extra video: {dollars(CENTS_PER_SECOND)} a second</h3>
              <p className="mt-2 text-sm text-muted">No subscription needed, and it never expires. You only use the seconds delivered; previews and failed renders are free.</p>
              <dl className="mt-4 space-y-1.5 text-sm">
                {[30, 300, 1200].map((n) => (
                  <div key={n} className="flex justify-between"><dt className="text-muted">{formatSeconds(n)} video</dt><dd className="font-medium">{dollars(n * CENTS_PER_SECOND)}</dd></div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-muted">Cheaper in bulk: {SECOND_PACKS.slice(1).map((k) => `${formatSeconds(k.seconds)} for $${k.price}`).join(", ")}.</p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-7">
              <h3 className="font-semibold">Hiring a creator: their price + {feeBps() / 100}%</h3>
              <p className="mt-2 text-sm text-muted">Post a brief at the price you choose. Human creators keep all of it; our service fee is added on top. You pay when you accept someone, and the money is released when you approve the video.</p>
              <p className="mt-3 text-sm text-muted">AI models that apply cost {dollars(AI_HIRE_CENTS)} for a {AI_HIRE_SECONDS}-second video, or your price if it&apos;s lower, with no fee.</p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-16 border-t border-line bg-surface">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 lg:grid-cols-[1fr_1.6fr]">
            <div>
              <p className="eyebrow">FAQ</p>
              <h2 className="mt-3 text-4xl font-semibold tracking-tight">Questions brands ask first.</h2>
            </div>
            <div className="divide-y divide-line border-y border-line">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-lg font-medium [&::-webkit-details-marker]:hidden">
                    {q}
                    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line text-muted transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 max-w-2xl leading-relaxed text-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="grain relative overflow-hidden bg-night text-white">
          <div className="mx-auto max-w-4xl px-5 py-28 text-center">
            <h2 className="text-5xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
              Your next winning ad is <span className="display italic text-accent">one brief away.</span>
            </h2>
            <p className="mx-auto mt-6 max-w-xl text-lg text-white/65">
              Tell us what you sell. We&apos;ll cast the creators, write the scripts and deliver ads you can run this week.
            </p>
            <div className="mt-10 flex flex-wrap justify-center gap-3">
              <Link href={start} className="btn-glow">Start a campaign <span aria-hidden>→</span></Link>
              <Link href="#pricing" className="btn-glass">See pricing</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

function CreatorCard({ c }: { c: ShowcaseCreator }) {
  return (
    <li className="group relative overflow-hidden rounded-2xl bg-night">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
      <img src={c.portrait} alt={`Portrait of ${c.name}`} loading="lazy" className="aspect-[3/4] w-full object-cover object-top transition duration-500 group-hover:scale-105" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
      <span className="absolute left-3 top-3 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white backdrop-blur">AI creator</span>
      <div className="absolute inset-x-0 bottom-0 p-4 text-white">
        <p className="font-semibold leading-tight">{c.name}</p>
        <p className="mt-0.5 text-xs text-white/60">Age {c.ageRange} · {c.looks.length} looks</p>
        {c.niches.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {c.niches.slice(0, 2).map((n) => (
              <span key={n} className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] backdrop-blur">{n}</span>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}
