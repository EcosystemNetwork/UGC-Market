"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "./api";

type StyleOpt = { style: string; label: string; previewUrl: string };
export type CastingPick = { id: string; name: string; reasons: string[]; styles: StyleOpt[] };
export type ShortlistEntry = { modelId: string; name: string; style: string; styleLabel: string; previewUrl: string | null; source: string };

/** Recommended roster models for a campaign, plus the brand's shortlist (CampaignModel rows). */
export function CastingPanel({
  campaignId,
  recommendations,
  shortlist,
  readOnly,
}: {
  campaignId: string;
  recommendations: CastingPick[];
  shortlist: ShortlistEntry[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [styleFor, setStyleFor] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const listed = new Set(shortlist.map((s) => `${s.modelId}:${s.style}`));

  async function call(key: string, method: "POST" | "DELETE", body: Record<string, string>) {
    setMsg("");
    setBusy(key);
    try {
      await api(`/api/campaigns/${campaignId}/models`, method, body);
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="casting-h" className="mt-10">
      <h2 id="casting-h" className="text-lg font-semibold tracking-tight">Models</h2>
      <p className="mt-1 text-sm text-muted">
        Best fits from the roster for this campaign&apos;s niche, platforms, tone and audience. Shortlisted models appear first when you render videos.{" "}
        <Link href="/models" className="underline hover:text-ink">Browse all models</Link>
      </p>

      {shortlist.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-medium">Shortlist</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {shortlist.map((s) => {
              const key = `${s.modelId}:${s.style}`;
              return (
                <li key={key} className="flex items-center gap-2 rounded-full border border-line py-1 pl-1 pr-3 text-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                  {s.previewUrl ? <img src={s.previewUrl} alt="" className="h-7 w-7 rounded-full object-cover object-top" /> : <span className="h-7 w-7 rounded-full bg-black/5" />}
                  <span>
                    {s.name} <span className="text-muted">· {s.styleLabel}</span>
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="text-muted hover:text-bad"
                      aria-label={`Remove ${s.name}, ${s.styleLabel}, from the shortlist`}
                      disabled={busy === key}
                      onClick={() => call(key, "DELETE", { modelId: s.modelId, style: s.style })}
                    >
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {recommendations.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No roster models are available yet.</p>
      ) : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recommendations.map((m) => {
            // Open on the style already shortlisted for this model, if any.
            const style = styleFor[m.id] ?? shortlist.find((s) => s.modelId === m.id)?.style ?? m.styles[0]?.style;
            const opt = m.styles.find((s) => s.style === style) ?? m.styles[0];
            const key = `${m.id}:${style}`;
            const on = listed.has(key);
            return (
              <li key={m.id} className="card flex min-w-0 gap-4 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                {opt && <img src={opt.previewUrl} alt={`${m.name}, ${opt.label}`} loading="lazy" className="h-28 w-24 shrink-0 rounded-md object-cover object-top" />}
                <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
                  <p className="font-medium">{m.name}</p>
                  {m.reasons.length > 0 ? (
                    <ul className="space-y-0.5 text-xs text-muted">
                      {m.reasons.slice(0, 3).map((r) => <li key={r} className="line-clamp-2">{r}</li>)}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted">General fit</p>
                  )}
                  <div className="mt-auto flex items-center gap-2">
                    <select
                      className="btn min-w-0 flex-1 py-1 text-xs"
                      aria-label={`Style for ${m.name}`}
                      value={style}
                      disabled={readOnly}
                      onChange={(e) => setStyleFor((s) => ({ ...s, [m.id]: e.target.value }))}
                    >
                      {m.styles.map((s) => <option key={s.style} value={s.style}>{s.label}</option>)}
                    </select>
                    <button
                      type="button"
                      className={`btn py-1 text-xs ${on ? "" : "btn-primary"}`}
                      disabled={readOnly || busy === key || !style}
                      onClick={() =>
                        on
                          ? call(key, "DELETE", { modelId: m.id, style })
                          : call(key, "POST", { modelId: m.id, style, source: "ai_recommended", reason: m.reasons.join("; ") })
                      }
                    >
                      {on ? "Shortlisted ✓" : "Shortlist"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {msg && <p role="alert" className="mt-3 text-sm text-bad">{msg}</p>}
    </section>
  );
}
