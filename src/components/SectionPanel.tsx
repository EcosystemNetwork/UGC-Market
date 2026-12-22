"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, waitForJob } from "./api";
import { ContentEditor, ContentView } from "./StructuredContent";
import { SECTION_META, type SectionKey } from "@/lib/campaign-schema";
import { toMarkdown } from "@/lib/render";

type Section = { version: number; content: unknown; approved: boolean; source: string; createdAt: string };
type Version = { version: number; source: string; createdAt: string; approved: boolean };

const TONES = ["more casual", "more professional", "more playful", "more urgent", "warmer", "more premium"];
const LANGUAGES = ["Spanish", "French", "German", "Portuguese", "Italian", "Dutch", "Japanese", "Korean", "Hindi", "Arabic"];

const SOURCE_LABEL: Record<string, string> = {
  ai: "Generated",
  manual: "Edited by hand",
  regenerate: "Regenerated",
  alternative: "Alternative",
  expand: "Expanded",
  simplify: "Simplified",
  tone: "Tone changed",
  translate: "Translated",
  rebuild: "Rebuilt from script",
  restore: "Restored",
  template: "From template",
};

/** The script being produced, and the sections written for a different one. */
export type ScriptSelection = { index: number; title: string; stale: { key: SectionKey; approved: boolean }[] };

const titles = (keys: SectionKey[]) => keys.map((k) => SECTION_META[k].title.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1");

export function SectionPanel({
  campaignId,
  sectionKey,
  section,
  script,
  readOnly,
}: {
  campaignId: string;
  sectionKey: SectionKey;
  section?: Section;
  script: ScriptSelection | null;
  readOnly: boolean;
}) {
  const router = useRouter();
  const meta = SECTION_META[sectionKey];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [history, setHistory] = useState<Version[] | null>(null);

  const base = `/api/campaigns/${campaignId}/sections/${sectionKey}`;

  async function run(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ kind: "ok", text });
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const aiOp = (op: string, arg?: string, label = op) =>
    run(label, async () => {
      const { jobId } = await api<{ jobId: string }>(`${base}/ai`, "POST", { op, arg });
      const j = await waitForJob(jobId, () => {});
      if (j.status === "failed") throw new Error(j.error ?? "The AI action failed.");
      setHistory(null);
      return "New version saved. The previous one is in History.";
    });

  const selectScript = (itemIndex: number) =>
    run("selecting script", async () => {
      await api(`/api/campaigns/${campaignId}/selections/scripts`, "PUT", { itemIndex, version: section?.version });
    });

  const rebuild = (keys: SectionKey[]) =>
    run("rebuilding from the selected script", async () => {
      const { jobId } = await api<{ jobId: string }>(`/api/campaigns/${campaignId}/rebuild`, "POST", { keys });
      const j = await waitForJob(jobId, () => {});
      if (j.status === "failed") throw new Error(j.error ?? "The rebuild failed.");
      setHistory(null);
      return `Rebuilt the ${titles(keys)}. Previous versions are in History.`;
    });

  async function saveEdit() {
    await run("save", async () => {
      await api(base, "PUT", { content: draft });
      setEditing(false);
      setHistory(null);
      return "Saved as a new version.";
    });
  }

  async function toggleHistory() {
    if (history) return setHistory(null);
    const r = await api<{ versions: Version[] }>(`${base}/history`);
    setHistory(r.versions);
  }

  if (!section) {
    return (
      <div className="card p-8 text-center">
        <h2 className="text-lg font-semibold">{meta.title}</h2>
        <p className="mt-2 text-muted">Not generated yet. Generate the campaign to fill this section.</p>
      </div>
    );
  }

  const disabled = readOnly || busy !== null;
  // On Scripts, offer every out-of-date section; on an out-of-date section, just that one.
  const stale = (script?.stale ?? []).filter((s) => sectionKey === "scripts" || s.key === sectionKey);
  const rebuildable = stale.filter((s) => !s.approved).map((s) => s.key);
  const locked = stale.filter((s) => s.approved).map((s) => s.key);

  return (
    <section aria-labelledby={`h-${sectionKey}`} className="card">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-6 py-4">
        <div>
          <h2 id={`h-${sectionKey}`} className="text-lg font-semibold">{meta.title}</h2>
          <p className="mt-0.5 text-xs text-muted">
            v{section.version} · {SOURCE_LABEL[section.source] ?? section.source} · {new Date(section.createdAt).toLocaleString()}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled || editing}
          aria-pressed={section.approved}
          onClick={() => run("approve", async () => { await api(base, "PATCH", { approved: !section.approved }); })}
          className={`btn btn-sm ${section.approved ? "border-ok bg-ok text-white hover:bg-ok" : ""}`}
          title="Approved sections are kept as-is when you regenerate the campaign"
        >
          {section.approved ? "✓ Approved" : "Approve"}
        </button>
      </header>

      {!editing && (
        <div className="no-print flex flex-wrap items-center gap-1.5 border-b border-line bg-paper/50 px-6 py-2.5">
          <button className="btn btn-sm" disabled={disabled} onClick={() => { setDraft(structuredClone(section.content)); setEditing(true); setMsg(null); }}>Edit</button>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <button className="btn btn-sm" disabled={disabled || section.approved} onClick={() => aiOp("regenerate")} title={section.approved ? "Unapprove to replace" : undefined}>Regenerate</button>
          <button className="btn btn-sm" disabled={disabled || section.approved} onClick={() => aiOp("alternative")}>Alternative</button>
          <button className="btn btn-sm" disabled={disabled} onClick={() => aiOp("expand")}>Expand</button>
          <button className="btn btn-sm" disabled={disabled} onClick={() => aiOp("simplify")}>Simplify</button>
          <select
            aria-label="Change tone"
            className="btn btn-sm w-auto pr-1"
            disabled={disabled}
            value=""
            onChange={(e) => e.target.value && aiOp("tone", e.target.value)}
          >
            <option value="">Tone…</option>
            {TONES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
          </select>
          <select
            aria-label="Translate"
            className="btn btn-sm w-auto pr-1"
            disabled={disabled}
            value=""
            onChange={(e) => e.target.value && aiOp("translate", e.target.value)}
          >
            <option value="">Translate…</option>
            {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          <button
            className="btn btn-sm"
            onClick={async () => {
              await navigator.clipboard.writeText(`# ${meta.title}\n\n${toMarkdown(section.content)}`);
              setMsg({ kind: "ok", text: "Copied as Markdown." });
            }}
          >
            Copy
          </button>
          <button className="btn btn-sm" aria-expanded={Boolean(history)} onClick={toggleHistory}>History</button>
          <button
            className="btn btn-sm"
            disabled={disabled}
            onClick={() => run("template", async () => {
              await api("/api/templates", "POST", { campaignId, sectionKey });
              return "Saved to Templates.";
            })}
          >
            Save as template
          </button>
        </div>
      )}

      {(busy || msg) && (
        <p role="status" aria-live="polite" className={`px-6 pt-3 text-sm ${msg?.kind === "err" ? "text-bad" : busy ? "text-muted" : "text-ok"}`}>
          {busy ? (busy === "save" ? "Saving…" : `Working on it: ${busy}…`) : msg?.text}
        </p>
      )}

      {script && stale.length > 0 && !editing && (
        <div className="no-print mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/40 bg-warn/5 px-4 py-3 text-sm">
          <p>
            The {titles(stale.map((s) => s.key))} {stale.length > 1 ? "weren't" : "wasn't"} written for the current version of “{script.title}”.
            {locked.length > 0 && <span className="text-muted"> Unapprove the {titles(locked)} to rebuild.</span>}
          </p>
          {rebuildable.length > 0 && (
            <button type="button" className="btn btn-sm" disabled={disabled} onClick={() => rebuild(rebuildable)}>Rebuild from this script</button>
          )}
        </div>
      )}

      {history && (
        <div className="mx-6 mt-4 rounded-md border border-line">
          <p className="border-b border-line px-4 py-2 text-sm font-medium">Version history</p>
          <ul className="max-h-60 divide-y divide-line overflow-y-auto text-sm">
            {history.map((v) => (
              <li key={v.version} className="flex items-center justify-between px-4 py-2">
                <span>
                  v{v.version} · {SOURCE_LABEL[v.source] ?? v.source}
                  <span className="text-muted"> · {new Date(v.createdAt).toLocaleString()}</span>
                </span>
                {v.version === section.version ? (
                  <span className="text-xs text-muted">Current</span>
                ) : (
                  <button
                    className="btn btn-sm"
                    disabled={disabled}
                    onClick={() => run("restore", async () => {
                      await api(`${base}/history`, "POST", { version: v.version });
                      setHistory(null);
                      return `Restored v${v.version} as a new version.`;
                    })}
                  >
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="px-6 py-6">
        {editing ? (
          <div>
            <ContentEditor value={draft} onChange={setDraft} />
            <div className="sticky bottom-0 mt-6 flex gap-2 border-t border-line bg-surface py-4">
              <button className="btn btn-primary" disabled={busy !== null} onClick={saveEdit}>Save changes</button>
              <button className="btn" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <ContentView
            value={section.content}
            itemAction={
              sectionKey === "scripts" && script
                ? {
                    field: "scripts",
                    render: (i) =>
                      i === script.index ? (
                        <span className="text-sm font-medium text-ok">✓ Selected</span>
                      ) : (
                        <button type="button" className="btn btn-sm no-print" disabled={disabled} aria-label={`Select script ${i + 1}`} onClick={() => selectScript(i)}>Select</button>
                      ),
                  }
                : undefined
            }
          />
        )}
      </div>
    </section>
  );
}
