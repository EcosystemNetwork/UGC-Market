import Link from "next/link";
import { canEdit, requireCtx } from "@/lib/auth";
import { OwnModels, type OwnModel } from "@/components/OwnModels";
import { db } from "@/lib/db";
import { CORE_ROSTER_SIZE, MODEL_STYLE_KEYS, MODEL_STYLES, filterRoster, jsonStrings, styleLabel } from "@/lib/models";

export const metadata = { title: "Models" };

/** Distinct values in use, so every filter option matches at least one model. */
const options = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

export default async function Models({ searchParams }: PageProps<"/models">) {
  const ctx = await requireCtx();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const query = { q: one("q"), platform: one("platform"), age: one("age"), tone: one("tone") };
  const filtered = Object.values(query).some(Boolean);
  // Placeholders from seed-core-models.ts stay "draft"; only curated models are shown.
  const rows = await db.ugcModel.findMany({
    where: { isCore: true, status: "active" },
    orderBy: { coreRank: "asc" },
    include: { styles: true },
  });
  const ownRows = await db.ugcModel.findMany({
    where: { ownerOrgId: ctx.org.id, isCore: false, status: { in: ["active", "paused"] } },
    orderBy: { createdAt: "desc" },
    include: { styles: { where: { status: "ready", previewUrl: { not: null } } } },
  });
  const ownModels: OwnModel[] = ownRows.map((m) => ({
    id: m.id,
    name: m.name,
    ageRange: m.ageRange,
    status: m.status,
    realPerson: m.origin === "real_person",
    consentUrl: canEdit(ctx) ? m.consentRef : null,
    styles: m.styles
      .map((s) => ({ style: s.style, previewUrl: s.previewUrl! }))
      .sort((a, b) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never)),
  }));
  const models = rows.map((m) => ({ ...m, niches: jsonStrings(m.niches), platforms: jsonStrings(m.platforms), tone: jsonStrings(m.tone) }));
  const shown = filterRoster(models, query);
  const selects = [
    { name: "platform", label: "Platform", any: "Any platform", values: options(models.flatMap((m) => m.platforms)) },
    { name: "age", label: "Age", any: "Any age", values: options(models.map((m) => m.ageRange)) },
    { name: "tone", label: "Tone", any: "Any tone", values: options(models.flatMap((m) => m.tone)) },
  ] as const;
  const comingSoon = Math.max(CORE_ROSTER_SIZE - models.length, 0);

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Models</h1>
      <p className="mt-1 text-muted">
        {models.length} of {CORE_ROSTER_SIZE} core UGC creators are live. Every core model is an original, openly-AI character.
      </p>

      <OwnModels models={ownModels} readOnly={!canEdit(ctx)} />

      <h2 className="mt-10 text-lg font-semibold tracking-tight">Core roster</h2>
      {models.length > 0 && (
        <>
          {/* Keyed by the query so Reset and back/forward also reset the uncontrolled inputs. */}
          <form key={JSON.stringify(query)} method="get" role="search" className="card mt-6 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <input type="search" name="q" defaultValue={query.q} placeholder="Name, niche or keyword" className="input" aria-label="Search models" />
            {selects.map((s) => (
              <select key={s.name} name={s.name} defaultValue={query[s.name]} className="input" aria-label={s.label}>
                <option value="">{s.any}</option>
                {s.values.map((v) => <option key={v}>{v}</option>)}
              </select>
            ))}
            <div className="flex gap-2">
              <button className="btn btn-primary">Filter</button>
              {filtered && <Link href="/models" className="btn">Reset</Link>}
            </div>
          </form>
          {filtered && (
            <p role="status" className="mt-4 text-sm text-muted">
              Showing {shown.length} of {models.length} models
            </p>
          )}
        </>
      )}

      {models.length === 0 ? (
        <p className="mt-8 text-sm text-muted">No models yet. Run the LOAR roster import to load them.</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">No models match. Try fewer filters.</p>
      ) : (
        <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => {
            const realistic = m.styles.find((s) => s.style === "realistic");
            const ready = new Set(m.styles.filter((s) => s.status === "ready").map((s) => s.style));
            const extra = m.styles
              .filter((s) => s.style !== "realistic" && s.status === "ready" && s.previewUrl)
              .sort((a, b) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never));
            const { niches, platforms } = m;
            return (
              <li key={m.id} className="card flex flex-col overflow-hidden">
                <div className="aspect-[4/5] bg-black/5">
                  {realistic?.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store; not in next/image config
                    <img src={realistic.previewUrl} alt={`Portrait of ${m.name}`} loading="lazy" className="h-full w-full object-cover object-top" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-muted">No preview yet</div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-3 p-5">
                  <div>
                    <p className="text-xs text-muted">#{m.coreRank} · Age {m.ageRange}</p>
                    <h2 className="font-semibold">{m.name}</h2>
                  </div>
                  <p className="line-clamp-3 text-sm text-muted">{m.bio}</p>
                  {niches.length > 0 && (
                    <p className="text-sm">
                      <span className="text-muted">Best for: </span>
                      {niches.slice(0, 4).join(", ")}
                    </p>
                  )}
                  {platforms.length > 0 && (
                    <p className="text-sm">
                      <span className="text-muted">Platforms: </span>
                      {platforms.join(", ")}
                    </p>
                  )}
                  {extra.length > 0 && (
                    <ul aria-label="Other styles" className="grid grid-cols-3 gap-2">
                      {extra.map((s) => (
                        <li key={s.style}>
                          <a href={s.previewUrl!} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md bg-black/5">
                            {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                            <img src={s.previewUrl!} alt={`${m.name}, ${styleLabel(s.style)}`} loading="lazy" className="aspect-square w-full object-cover object-top" />
                          </a>
                          <p className="mt-1 text-center text-xs text-muted">{styleLabel(s.style)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-auto pt-2 text-xs text-muted">
                    Available in: {MODEL_STYLES.filter((s) => ready.has(s.key)).map((s) => s.label).join(", ") || "no styles yet"}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {comingSoon > 0 && (
        <section className="mt-10 rounded-lg border border-dashed border-line p-8 text-center">
          <h2 className="font-semibold">{comingSoon} more models coming soon</h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-muted">
            We&apos;re building the full {CORE_ROSTER_SIZE}-creator roster.
          </p>
        </section>
      )}
    </div>
  );
}
