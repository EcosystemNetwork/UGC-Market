"use client";
import { useEffect, useState } from "react";
import { api, waitForJob } from "./api";
import type { VideoView } from "@/lib/video/view";

export type PresenterOption = {
  id: string;
  name: string;
  niches: string[];
  styles: { style: string; label: string; previewUrl: string }[];
};

export type VoiceOption = { key: string; label: string; summary: string; sampleUrl: string | null };

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export function VideosPanel({
  campaignId,
  scripts,
  presenters,
  initial,
  readOnly,
  providerLabel,
  centsPerSecond,
  videosLeft,
  finals = false,
  voices = [],
}: {
  campaignId: string;
  scripts: { title: string; scenes: number }[];
  presenters: PresenterOption[];
  initial: VideoView[];
  readOnly: boolean;
  providerLabel: string;
  centsPerSecond: number;
  /** Finished videos left: plan allowance + video credits. */
  videosLeft: number;
  /** A video model is configured, so finals can be rendered (otherwise only free previews). */
  finals?: boolean;
  /** Voice presets offered; empty when voices aren't set up. */
  voices?: VoiceOption[];
}) {
  const [videos, setVideos] = useState(initial);
  const [scriptIndex, setScriptIndex] = useState(0);
  const [modelId, setModelId] = useState(presenters[0]?.id ?? "");
  const presenter = presenters.find((p) => p.id === modelId);
  const [style, setStyle] = useState(presenter?.styles[0]?.style ?? "realistic");
  const [voice, setVoice] = useState("");
  const voicePreset = voices.find((v) => v.key === voice);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const running = videos.find((v) => v.status === "queued" || v.status === "running");

  async function refresh() {
    const r = await api<{ videos: VideoView[] }>(`/api/campaigns/${campaignId}/videos`);
    setVideos(r.videos);
  }

  // Follow a render in progress.
  useEffect(() => {
    if (!running) return;
    let alive = true;
    waitForJob(running.id, (j) => {
      if (!alive) return;
      setVideos((vs) => vs.map((v) => (v.id === j.id ? { ...v, status: j.status, progress: j.progress, stageLabel: j.stageLabel, error: j.error } : v)));
    })
      .then(() => {
        if (alive) void refresh();
      })
      .catch(() => {
        if (alive) setMsg("Lost contact with the server. Refresh to see the render's status.");
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.id]);

  async function render(preview: boolean) {
    setMsg("");
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaignId}/videos`, "POST", { scriptIndex, modelId, style, voice: voice || undefined, preview });
      await refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Rough estimate before the script is adapted: ~6 s per scene + nothing for the end card.
  const scenes = Math.min(scripts[scriptIndex]?.scenes ?? 5, 6);
  const estimate = finals && centsPerSecond > 0 ? `final ≈ ${usd(scenes * 6 * centsPerSecond)} in video-model cost` : "previews are free";

  return (
    <section aria-labelledby="videos-h" className="mt-10">
      <h2 id="videos-h" className="text-lg font-semibold tracking-tight">Videos</h2>
      <p className="mt-1 text-sm text-muted">
        Turn a script into a finished vertical ad, presented by a roster model. Every video carries an &ldquo;AI-generated&rdquo; label and
        presents the product rather than claiming personal use.
      </p>

      {scripts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Generate the campaign&apos;s scripts first.</p>
      ) : presenters.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No presenters are available yet. Import the roster on the Models page.</p>
      ) : (
        <div className="card mt-4 space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">Script</span>
              <select className="btn mt-1 w-full" value={scriptIndex} onChange={(e) => setScriptIndex(Number(e.target.value))} disabled={readOnly}>
                {scripts.map((s, i) => (
                  <option key={i} value={i}>{s.title || `Script ${i + 1}`}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium">Style</span>
              <select className="btn mt-1 w-full" value={style} onChange={(e) => setStyle(e.target.value)} disabled={readOnly}>
                {presenter?.styles.map((s) => (
                  <option key={s.style} value={s.style}>{s.label}</option>
                ))}
              </select>
            </label>
          </div>

          {/* Fieldsets default to min-width: min-content, which would stretch the page instead of scrolling the list. */}
          <fieldset className="min-w-0">
            <legend className="text-sm font-medium">Presenter</legend>
            <ul className="mt-2 flex gap-3 overflow-x-auto pb-2">
              {presenters.map((p) => {
                const img = p.styles.find((s) => s.style === style)?.previewUrl ?? p.styles[0]?.previewUrl;
                const on = p.id === modelId;
                return (
                  <li key={p.id} className="shrink-0">
                    <button
                      type="button"
                      disabled={readOnly}
                      aria-pressed={on}
                      onClick={() => {
                        setModelId(p.id);
                        if (!p.styles.some((s) => s.style === style)) setStyle(p.styles[0]?.style ?? "realistic");
                      }}
                      className={`w-24 overflow-hidden rounded-md border text-left text-xs ${on ? "border-ink ring-2 ring-ink" : "border-line hover:border-ink/40"}`}
                      title={p.niches.join(", ")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {img && <img src={img} alt="" className="aspect-square w-full object-cover" loading="lazy" />}
                      <span className="block truncate px-1.5 py-1">{p.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {voices.length > 0 && (
            <div className="grid items-end gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium">Voice</span>
                <select className="btn mt-1 w-full" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={readOnly}>
                  <option value="">Presenter&apos;s own voice</option>
                  {voices.map((v) => (
                    <option key={v.key} value={v.key}>{v.label}: {v.summary}</option>
                  ))}
                </select>
              </label>
              {voicePreset?.sampleUrl && (
                <audio key={voicePreset.key} controls preload="none" src={voicePreset.sampleUrl} className="h-9 w-full" aria-label={`Sample of the ${voicePreset.label} voice`} />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button className={`btn ${finals ? "" : "btn-primary"}`} disabled={readOnly || busy || Boolean(running) || !modelId} onClick={() => render(true)}>
              {running ? "Rendering…" : "Preview free"}
            </button>
            {finals && (
              <button className="btn btn-primary" disabled={readOnly || busy || Boolean(running) || !modelId || videosLeft <= 0} onClick={() => render(false)}>
                Render final video
              </button>
            )}
            <span className="text-xs text-muted">
              {estimate}
              {finals ? ` · ${videosLeft} final${videosLeft === 1 ? "" : "s"} left` : " · finals aren't set up on this server yet"}
              {finals && videosLeft <= 0 && (
                <>
                  {" · "}
                  <a className="underline" href="/billing">Buy video credits</a>
                </>
              )}
            </span>
          </div>
          {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
        </div>
      )}

      {videos.length > 0 && (
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {videos.map((v) => (
            <li key={v.id} className="card overflow-hidden">
              {v.url ? (
                <video src={v.url} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black" />
              ) : (
                <div className="flex aspect-[9/16] w-full flex-col items-center justify-center gap-3 bg-black/5 p-6 text-center text-sm" role="status" aria-live="polite">
                  {v.status === "failed" ? (
                    <p className="text-bad">{v.error ?? "The render failed."}<br /><span className="text-muted">Failed renders are free: nothing is counted and a spent credit comes back.</span></p>
                  ) : (
                    <>
                      <span className="font-medium">{v.stageLabel ?? "Queued…"}</span>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-line" aria-hidden>
                        <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.max(3, v.progress)}%` }} />
                      </div>
                      <span className="font-mono text-muted">{v.progress}%</span>
                    </>
                  )}
                </div>
              )}
              <div className="space-y-2 p-4 text-sm">
                <p className="font-medium">{v.scriptTitle ?? "Video"}</p>
                <p className="text-xs text-muted">
                  {[v.modelName, v.style, v.seconds ? `${v.seconds}s` : null, v.estimatedCents ? `~${usd(v.estimatedCents)}` : null].filter(Boolean).join(" · ")}
                </p>
                {v.preview && v.url && <p className="text-xs text-muted">Free preview: still image with captions and timing. Render the final for the real video.</p>}
                {v.voice && v.url && <p className="text-xs text-muted">Voice: {v.voice}</p>}
                {v.productInFrame && <p className="text-xs text-muted">Your product is in the presenter&apos;s hands.</p>}
                {v.productNote && <p className="text-xs text-muted">{v.productNote}</p>}
                {v.voiceNote && <p className="text-xs text-muted">{v.voiceNote}</p>}
                {v.url && (
                  <a className="btn" href={`${v.url}?download=1`}>Download MP4</a>
                )}
                {v.adapted && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted">Script as rendered</summary>
                    <ol className="mt-2 list-decimal space-y-1 pl-4">
                      {v.adapted.shots.map((s, i) => <li key={i}>{s.line}</li>)}
                      <li>End card: {v.adapted.cta}</li>
                    </ol>
                    {v.adapted.changes.length > 0 && (
                      <>
                        <p className="mt-2 font-medium">Changed for an AI presenter</p>
                        <ul className="list-disc pl-4 text-muted">{v.adapted.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
                      </>
                    )}
                  </details>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
