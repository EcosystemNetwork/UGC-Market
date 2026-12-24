"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "./api";
import { AreaField, ChipGroup, TextField } from "./Field";
import { MAX_AI_REVISIONS, MAX_REVISIONS } from "@/lib/marketplace/fees";
import { AI_HIRE_CENTS, AI_HIRE_SECONDS, dollars } from "@/lib/pricing";
import type { ApplicationView, BrandBriefView } from "@/lib/marketplace/views";

const PLATFORM_OPTIONS = ["TikTok", "Instagram Reels", "YouTube Shorts", "YouTube", "Facebook", "Pinterest", "X", "LinkedIn"] as const;
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: c % 100 ? 2 : 0 });
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export type BriefDraft = {
  title: string;
  summary: string;
  deliverables: string[];
  platforms: string[];
  niches: string[];
  priceCents: number;
  slots: number;
  openTo: string;
  applicationDeadline: string | null;
  submissionDeadline: string | null;
};

/**
 * The campaign's paid brief: what creators see and apply to, and every applicant and hire.
 * Hires move through escrow: accept → pay → video delivered → approve (release) or revision.
 */
export function BriefPanel({
  campaignId,
  brief,
  draft,
  feePercent,
  scripts,
  readOnly,
  moneyRole,
  paymentsLabel,
}: {
  campaignId: string;
  brief: BrandBriefView | null;
  draft: BriefDraft;
  feePercent: number;
  scripts: string[];
  readOnly: boolean;
  moneyRole: boolean;
  paymentsLabel: string;
}) {
  const router = useRouter();
  const src = brief ?? { ...draft, status: "new" };
  const [f, setF] = useState({
    title: src.title,
    summary: src.summary,
    deliverables: src.deliverables.join("\n"),
    platforms: src.platforms,
    niches: src.niches.join(", "),
    price: String(src.priceCents / 100),
    slots: String(src.slots),
    openTo: src.openTo,
    applicationDeadline: day(src.applicationDeadline),
    submissionDeadline: day(src.submissionDeadline),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const set = (k: keyof typeof f) => (v: string | string[]) => setF((p) => ({ ...p, [k]: v }));

  const priceCents = Math.round(parseFloat(f.price.replace(/[$,]/g, "")) * 100) || 0;
  const slots = parseInt(f.slots, 10) || 0;
  const fee = Math.round((priceCents * (brief?.feePercent ?? feePercent)) / 100);
  const locked = brief?.status === "closed" || brief?.status === "cancelled";

  async function run(key: string, fn: () => Promise<unknown>, okText?: string) {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      if (okText) setMsg({ text: okText, bad: false });
      router.refresh();
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    api(`/api/campaigns/${campaignId}/brief`, "PUT", {
      title: f.title,
      summary: f.summary,
      deliverables: f.deliverables,
      platforms: f.platforms,
      niches: f.niches,
      price: f.price,
      slots: f.slots,
      openTo: f.openTo,
      applicationDeadline: f.applicationDeadline,
      submissionDeadline: f.submissionDeadline,
    });

  async function publish() {
    const total = usd((priceCents + fee) * slots);
    if (!confirm(`Publish "${f.title}"?\n\n${slots} creator${slots === 1 ? "" : "s"} × ${usd(priceCents)} + ${usd(fee)} fee = up to ${total}.\nYou only pay when you accept someone.`)) return;
    await run("publish", async () => {
      if (!locked) await save(); // a closed brief can't be edited until it reopens
      await api(`/api/campaigns/${campaignId}/brief`, "POST", { action: "publish" });
    }, "Published. Creators can apply now.");
  }

  const applicants = brief?.applications.filter((a) => a.status === "applied") ?? [];
  const hires = brief?.applications.filter((a) => a.status === "accepted" || a.hireStatus === "refunded") ?? [];

  return (
    <section id="brief" aria-labelledby="brief-h" className="mt-10 scroll-mt-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 id="brief-h" className="text-lg font-semibold tracking-tight">Paid brief</h2>
        {brief && <span className="rounded-full border border-line px-2.5 py-0.5 text-xs">{brief.statusLabel}</span>}
        {brief?.status === "open" && <Link href={`/briefs/${brief.id}`} className="text-sm text-muted underline hover:text-ink">View public listing</Link>}
      </div>
      <p className="mt-1 text-sm text-muted">
        Post this campaign for creators. Real creators and openly-AI roster models apply at your price; you pay into escrow when you accept
        someone, and the money is released when you approve their video. Creators get the full price; a {brief?.feePercent ?? feePercent}% service fee is added on top. AI models cost {dollars(AI_HIRE_CENTS)} for a {AI_HIRE_SECONDS}-second video with one revision, or your price if it&apos;s lower, with no fee.
        <span className="ml-1 text-xs">({paymentsLabel})</span>
      </p>

      {brief?.status === "pending_approval" && (
        <p role="status" className="mt-4 rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-sm">
          {brief.createdVia === "api" ? "Your AI agent drafted this brief." : "This brief is waiting for approval."} Check the price and details, then publish it.
        </p>
      )}

      <div className="card mt-4 grid gap-4 p-5 lg:grid-cols-2">
        {/* A disabled fieldset disables every field inside; "contents" keeps the card's grid layout. */}
        <fieldset disabled={readOnly || locked} className="contents">
        <TextField label="Title" required value={f.title} onChange={set("title")} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Price per creator (USD)" required value={f.price} onChange={set("price")} hint={`They get ${usd(priceCents)}; you pay ${usd(priceCents + fee)}.`} />
          <TextField label="Creators to hire" type="number" required value={f.slots} onChange={set("slots")} hint={`Up to ${usd((priceCents + fee) * slots)} total.`} />
        </div>
        <AreaField label="What creators will make" required rows={5} value={f.summary} onChange={set("summary")} />
        <AreaField label="Deliverables (one per line)" rows={5} value={f.deliverables} onChange={set("deliverables")} />
        <ChipGroup label="Platforms" options={PLATFORM_OPTIONS} value={f.platforms} onChange={set("platforms")} />
        <TextField label="Niches" value={f.niches} onChange={set("niches")} hint="Comma-separated; used for matching." />
        <fieldset>
          <legend className="label">Who can apply</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {[["all", "Creators and AI models"], ["human", "Human creators only"], ["ai", "AI roster only"]].map(([v, l]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="openTo" value={v} checked={f.openTo === v} onChange={() => set("openTo")(v)} disabled={readOnly || locked} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Applications close" type="date" value={f.applicationDeadline} onChange={set("applicationDeadline")} />
          <TextField label="Videos due" type="date" value={f.submissionDeadline} onChange={set("submissionDeadline")} />
        </div>
        </fieldset>
        {!readOnly && (
          <div className="flex flex-wrap gap-2 lg:col-span-2">
            {!locked && (
              <button type="button" className="btn" disabled={busy !== null} onClick={() => run("save", save, "Saved.")}>
                {busy === "save" ? "Saving…" : brief ? "Save changes" : "Save draft"}
              </button>
            )}
            {(!brief || brief.status === "draft" || brief.status === "pending_approval" || brief.status === "closed") && (
              <button type="button" className="btn btn-accent" disabled={busy !== null || !f.title || !f.summary} onClick={publish}>
                {busy === "publish" ? "Publishing…" : brief?.status === "closed" ? "Reopen" : "Approve and publish"}
              </button>
            )}
            {brief && brief.status === "open" && (
              <button type="button" className="btn" disabled={busy !== null} onClick={() => run("close", () => api(`/api/campaigns/${campaignId}/brief`, "POST", { action: "close" }), "Closed to new applications.")}>
                Close applications
              </button>
            )}
          </div>
        )}
        {msg && <p role={msg.bad ? "alert" : "status"} className={`text-sm lg:col-span-2 ${msg.bad ? "text-bad" : "text-ok"}`}>{msg.text}</p>}
      </div>

      {brief && (
        <>
          <h3 className="mt-8 text-base font-semibold">
            Applicants <span className="font-normal text-muted">({applicants.length})</span>
          </h3>
          {applicants.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{brief.status === "open" ? "No applicants yet." : "Publish the brief to receive applications."}</p>
          ) : (
            <ul className="mt-3 grid gap-3 md:grid-cols-2">
              {applicants.map((a) => (
                <li key={a.id} className="card flex gap-4 p-4">
                  <Avatar a={a} />
                  <div className="min-w-0 flex-1 text-sm">
                    <Who a={a} />
                    <p className="mt-1 line-clamp-3 text-muted">{a.pitch}</p>
                    {!readOnly && (
                      <div className="mt-3 flex gap-2">
                        <button className="btn btn-primary btn-sm" disabled={busy !== null || brief.hired >= brief.slots} onClick={() => run(a.id, () => api(`/api/applications/${a.id}`, "POST", { action: "accept" }))}>
                          Accept
                        </button>
                        <button className="btn btn-sm" disabled={busy !== null} onClick={() => run(a.id, () => api(`/api/applications/${a.id}`, "POST", { action: "reject" }))}>
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-8 text-base font-semibold">
            Hires <span className="font-normal text-muted">({brief.hired} of {brief.slots})</span>
          </h3>
          {hires.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Accept an applicant to hire them.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {hires.map((a) => (
                <Hire key={a.id} a={a} scripts={scripts} readOnly={readOnly} moneyRole={moneyRole} busy={busy} run={run} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Avatar({ a }: { a: ApplicationView }) {
  // eslint-disable-next-line @next/next/no-img-element -- remote creator/LOAR images
  return a.imageUrl ? <img src={a.imageUrl} alt="" className="h-16 w-14 shrink-0 rounded-md object-cover object-top" /> : <span className="h-16 w-14 shrink-0 rounded-md bg-black/5" />;
}

function Who({ a }: { a: ApplicationView }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {a.handle ? <Link href={`/creators/${a.handle}`} className="font-medium hover:underline">{a.name}</Link> : <span className="font-medium">{a.name}</span>}
      {a.kind === "ai" ? (
        <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent">AI · {a.styleLabel}</span>
      ) : (
        <span className="rounded-full bg-black/5 px-2 py-0.5 text-xs">Creator</span>
      )}
      {a.creator?.verified && <span className="text-xs text-ok">✓ verified</span>}
      {a.creator?.rating != null && <span className="text-xs text-muted">★ {a.creator.rating} ({a.creator.ratingCount})</span>}
    </p>
  );
}

function Hire({
  a,
  scripts,
  readOnly,
  moneyRole,
  busy,
  run,
}: {
  a: ApplicationView;
  scripts: string[];
  readOnly: boolean;
  moneyRole: boolean;
  busy: string | null;
  run: (key: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>;
}) {
  const [feedback, setFeedback] = useState("");
  const [script, setScript] = useState(0);
  const latest = a.submissions.at(-1);
  const post = (body: Record<string, unknown>) => () => api(`/api/applications/${a.id}`, "POST", body);
  const b = busy !== null;

  return (
    <li className="card p-4">
      <div className="flex gap-4">
        <Avatar a={a} />
        <div className="min-w-0 flex-1 text-sm">
          <Who a={a} />
          <p className="mt-1">
            <span className="font-medium">{a.hireLabel}</span>
            <span className="text-muted"> · {usd(a.amountCents)} to {a.kind === "ai" ? "UGC Market" : "creator"}{a.feeCents ? ` + ${usd(a.feeCents)} fee` : ""}</span>
            {a.revisions > 0 && <span className="text-muted"> · {a.revisions} revision{a.revisions > 1 ? "s" : ""}</span>}
          </p>
          {a.disputeReason && <p className="mt-1 text-bad">Dispute: {a.disputeReason}</p>}
          {a.disputeResolution && (
            <p className="mt-1">Resolved by UGC Market: {a.disputeResolution === "released" ? "creator paid" : "refunded to you"}. <span className="text-muted">{a.disputeNote}</span></p>
          )}
          {a.reviewBy && <p className="mt-1 text-muted">Review by {new Date(a.reviewBy).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, or it&apos;s approved and paid automatically.</p>}
          {a.releaseRequestedByAgent && a.hireStatus === "submitted" && <p className="mt-1 text-ok">Your AI agent recommends approving this video.</p>}

          {!readOnly && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {a.hireStatus === "awaiting_funding" && moneyRole && (
                <button className="btn btn-accent btn-sm" disabled={b} onClick={() => run(a.id, async () => {
                  const r = await api<{ checkoutUrl?: string }>(`/api/applications/${a.id}`, "POST", { action: "fund" });
                  if (r.checkoutUrl) window.location.href = r.checkoutUrl;
                })}>
                  Pay {usd(a.amountCents + a.feeCents)} into escrow
                </button>
              )}
              {a.hireStatus === "awaiting_funding" && !moneyRole && <span className="text-xs text-muted">An owner or admin needs to pay for this hire.</span>}

              {a.kind === "ai" && (a.hireStatus === "funded" || a.hireStatus === "revision_requested") && (
                scripts.length === 0 ? (
                  <span className="text-xs text-muted">Generate the campaign&apos;s scripts to produce this video.</span>
                ) : a.videoJob && (a.videoJob.status === "queued" || a.videoJob.status === "running") ? (
                  <span className="text-xs text-muted">Rendering… {a.videoJob.progress}% (refresh to update)</span>
                ) : (
                  <>
                    <select className="btn btn-sm" aria-label="Script" value={script} onChange={(e) => setScript(Number(e.target.value))}>
                      {scripts.map((s, i) => <option key={i} value={i}>{s}</option>)}
                    </select>
                    <button className="btn btn-primary btn-sm" disabled={b} onClick={() => run(a.id, post({ action: "produce", scriptIndex: script }), "Rendering started.")}>
                      {a.videoJob?.status === "failed" ? "Retry video" : "Produce video"}
                    </button>
                  </>
                )
              )}
              {a.kind === "human" && (a.hireStatus === "funded" || a.hireStatus === "revision_requested") && <span className="text-xs text-muted">Waiting for the creator&apos;s video.</span>}
              {moneyRole && (a.hireStatus === "awaiting_funding" || a.hireStatus === "funded") && (
                <button className="btn btn-ghost btn-sm" disabled={b} onClick={() => confirm("Cancel this hire? Money in escrow is refunded.") && run(a.id, post({ action: "cancel" }))}>
                  Cancel hire
                </button>
              )}
              {a.hireStatus === "approved" && <span className="text-xs text-muted">Approved. Payment is being released; if the creator hasn&apos;t set up payouts yet, it waits for them.</span>}
              {a.hireStatus === "released" && a.kind === "human" && a.rating == null && (
                <span className="flex items-center gap-1 text-xs">
                  Rate:
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} className="btn btn-ghost btn-sm px-1" aria-label={`${n} stars`} disabled={b} onClick={() => run(a.id, post({ action: "rate", rating: n }))}>★</button>
                  ))}
                </span>
              )}
              {a.rating != null && <span className="text-xs text-muted">You rated {a.rating}/5</span>}
            </div>
          )}
        </div>
      </div>

      {a.submissions.length > 0 && (
        <div className="mt-4 border-t border-line pt-4">
          <ol className="space-y-3 text-sm">
            {a.submissions.map((s, i) => (
              <li key={s.id}>
                <p>
                  <span className="text-muted">Version {i + 1} · </span>
                  {s.videoUrl.startsWith("/api/videos/") || s.videoUrl.startsWith("/api/deliveries/") ? (
                    <video src={s.videoUrl} controls preload="none" className="mt-1 aspect-[9/16] w-48 rounded-md bg-black" />
                  ) : (
                    <a href={s.videoUrl} target="_blank" rel="noreferrer noopener" className="underline">Open video ↗</a>
                  )}
                </p>
                {s.note && <p className="text-muted">“{s.note}”</p>}
                {s.decision && <p className="text-xs text-muted">{s.decision === "approved" ? "Approved" : `Revision asked: ${s.feedback}`}</p>}
              </li>
            ))}
          </ol>

          {!readOnly && a.hireStatus === "submitted" && latest && (
            <div className="mt-4 space-y-2">
              <AreaField label="Feedback" rows={2} value={feedback} onChange={setFeedback} hint="Required to ask for a revision (up to 2 per hire)." />
              <div className="flex flex-wrap gap-2">
                {moneyRole && (
                  <button className="btn btn-accent btn-sm" disabled={b} onClick={() => confirm(`Approve this video and release ${usd(a.amountCents)}?`) && run(a.id, post({ action: "approve", feedback }), "Approved.")}>
                    Approve and release payment
                  </button>
                )}
                <button className="btn btn-sm" disabled={b || feedback.trim().length < 10 || a.revisions >= (a.kind === "ai" ? MAX_AI_REVISIONS : MAX_REVISIONS)} onClick={() => run(a.id, post({ action: "revision", feedback }), "Sent back for a revision.")}>
                  Request revision
                </button>
                <button className="btn btn-ghost btn-sm" disabled={b || feedback.trim().length < 10} onClick={() => confirm("Open a dispute? Payment stays in escrow until the UGC Market team reviews it.") && run(a.id, post({ action: "dispute", reason: feedback }))}>
                  Open dispute
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
