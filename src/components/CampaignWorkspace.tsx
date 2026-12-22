"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { SectionPanel, type ScriptSelection } from "./SectionPanel";
import { GenerationProgress } from "./GenerationProgress";
import { MANUAL_STATUSES, SECTION_META, SECTION_ORDER, statusLabel, type SectionKey } from "@/lib/campaign-schema";

type Section = { version: number; content: unknown; approved: boolean; source: string; createdAt: string };

export function CampaignWorkspace({
  campaign,
  sections,
  script,
  runningJobId,
  lastError,
  readOnly,
  providerLabel,
}: {
  campaign: { id: string; name: string; status: string };
  sections: Partial<Record<SectionKey, Section>>;
  script: ScriptSelection | null;
  runningJobId: string | null;
  lastError: string | null;
  readOnly: boolean;
  providerLabel: string;
}) {
  const router = useRouter();
  const first = SECTION_ORDER.find((k) => sections[k]) ?? "strategy";
  const [active, setActive] = useState<SectionKey>(first);
  const [msg, setMsg] = useState("");
  const [jobId, setJobId] = useState(runningJobId);

  async function act(fn: () => Promise<void>) {
    setMsg("");
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  const approvedCount = SECTION_ORDER.filter((k) => sections[k]?.approved).length;
  const generatedCount = SECTION_ORDER.filter((k) => sections[k]).length;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="status">Campaign status</label>
        <select
          id="status"
          className="btn"
          disabled={readOnly}
          value={campaign.status}
          onChange={(e) => act(async () => {
            await api(`/api/campaigns/${campaign.id}`, "PATCH", { status: e.target.value });
            router.refresh();
          })}
        >
          {!MANUAL_STATUSES.includes(campaign.status as never) && <option value={campaign.status}>{statusLabel(campaign.status)}</option>}
          {MANUAL_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <Link className="btn" href={`/campaigns/${campaign.id}/setup`}>Edit inputs</Link>
        <Link className="btn" href={`/campaigns/${campaign.id}/setup?step=6`}>Regenerate…</Link>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <a className="btn" href={`/campaigns/${campaign.id}/print`} target="_blank" rel="noopener">Export PDF</a>
        <a className="btn" href={`/api/campaigns/${campaign.id}/export?format=md`}>Markdown</a>
        <a className="btn" href={`/api/campaigns/${campaign.id}/export?format=json`}>JSON</a>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <button className="btn" disabled={readOnly} onClick={() => act(async () => {
          await api("/api/templates", "POST", { campaignId: campaign.id });
          setMsg("Saved as a campaign template.");
        })}>Save as template</button>
        <button className="btn" disabled={readOnly} onClick={() => act(async () => {
          const r = await api<{ next: string }>("/api/campaigns", "POST", { duplicateOf: campaign.id });
          router.push(r.next);
        })}>Duplicate</button>
        <button className="btn btn-ghost text-bad" disabled={readOnly} onClick={() => act(async () => {
          if (!confirm(`Delete "${campaign.name}" and all its versions? This can't be undone.`)) return;
          await api(`/api/campaigns/${campaign.id}`, "DELETE");
          router.push("/campaigns");
        })}>Delete</button>
      </div>
      {msg && <p role="status" className="text-sm text-muted">{msg}</p>}

      {jobId && (
        <GenerationProgress
          jobId={jobId}
          onDone={() => {
            setJobId(null);
            router.refresh();
          }}
        />
      )}
      {!jobId && lastError && generatedCount < SECTION_ORDER.length && (
        <div role="alert" className="rounded-md border border-bad/30 bg-bad/5 p-4 text-sm">
          <p className="font-medium text-bad">The last generation stopped: {lastError}</p>
          <p className="mt-1 text-muted">Finished sections are saved below. <Link className="underline" href={`/campaigns/${campaign.id}/setup?step=6`}>Retry generation</Link>.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[14rem_1fr] [&>*]:min-w-0">
        <nav aria-label="Campaign sections" className="no-print lg:sticky lg:top-6 lg:self-start">
          <p className="mb-2 px-3 text-xs text-muted">{approvedCount}/{generatedCount} sections approved</p>
          <ul className="flex gap-1 overflow-x-auto lg:flex-col">
            {SECTION_ORDER.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  onClick={() => setActive(k)}
                  aria-current={active === k ? "true" : undefined}
                  className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm ${active === k ? "bg-ink text-white" : sections[k] ? "hover:bg-black/5" : "text-muted hover:bg-black/5"}`}
                >
                  {SECTION_META[k].title}
                  {script?.stale.some((s) => s.key === k) && (
                    <span role="img" aria-label="written for a different script" title="Written for a different script" className="ml-auto h-2 w-2 shrink-0 rounded-full bg-warn" />
                  )}
                  {sections[k]?.approved && <span aria-label="approved" className={active === k ? "text-white" : "text-ok"}>✓</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-4 px-3 text-xs text-muted">AI: {providerLabel}</p>
        </nav>
        <SectionPanel key={active} campaignId={campaign.id} sectionKey={active} section={sections[active]} script={script} readOnly={readOnly || Boolean(jobId)} />
      </div>
    </div>
  );
}
