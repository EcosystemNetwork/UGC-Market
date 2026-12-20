"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "../api";
import { TextField } from "../Field";

export type WorkItem = {
  id: string;
  briefId: string;
  title: string;
  brand: string;
  amountCents: number;
  status: string;
  hireStatus: string | null;
  hireLabel: string | null;
  due: string | null;
  reviewBy: string | null;
  disputeResolution: string | null;
  disputeNote: string | null;
  submissions: { id: string; videoUrl: string; decision: string | null; feedback: string | null }[];
};

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const STATUS: Record<string, string> = { applied: "Applied · waiting for the brand", rejected: "Not selected", withdrawn: "Withdrawn" };

export function CreatorWork({ items }: { items: WorkItem[] }) {
  if (items.length === 0) {
    return (
      <p className="mt-2 text-sm text-muted">
        Nothing yet. <Link href="/briefs" className="underline">Browse open briefs</Link> and apply.
      </p>
    );
  }
  return <ul className="mt-3 space-y-3">{items.map((i) => <Item key={i.id} i={i} />)}</ul>;
}

function Item({ i }: { i: WorkItem }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastFeedback = [...i.submissions].reverse().find((s) => s.decision === "revision")?.feedback;
  const canSubmit = i.hireStatus === "funded" || i.hireStatus === "revision_requested";

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await api(`/api/creator/applications/${i.id}`, "POST", body);
      setUrl("");
      setNote("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Upload the file as the raw request body, with progress (fetch has no upload progress). */
  function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    setProgress(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/creator/applications/${i.id}/upload?note=${encodeURIComponent(note)}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      setBusy(false);
      setProgress(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        setFile(null);
        setNote("");
        router.refresh();
      } else {
        try {
          setError(JSON.parse(xhr.responseText).error ?? `Upload failed (${xhr.status})`);
        } catch {
          setError(`Upload failed (${xhr.status})`);
        }
      }
    };
    xhr.onerror = () => {
      setBusy(false);
      setProgress(null);
      setError("Upload failed. Check your connection and try again.");
    };
    xhr.send(file);
  }

  return (
    <li className="card p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={`/briefs/${i.briefId}`} className="font-medium hover:underline">{i.title}</Link>
        <span className="font-medium">{usd(i.amountCents)}</span>
      </div>
      <p className="text-muted">{i.brand}{i.due ? ` · due ${i.due}` : ""}</p>
      <p className="mt-1">{i.hireLabel ?? STATUS[i.status] ?? i.status}</p>
      {i.hireStatus === "awaiting_funding" && <p className="text-muted">You&apos;re hired. Don&apos;t start until the brand has paid into escrow; this updates when they do.</p>}
      {i.hireStatus === "revision_requested" && lastFeedback && <p className="mt-1 rounded-md bg-warn/10 px-3 py-2">Brand feedback: {lastFeedback}</p>}
      {i.submissions.length > 0 && (
        <p className="mt-1 text-xs text-muted">
          Delivered: {i.submissions.map((s, n) => <a key={s.id} href={s.videoUrl} target="_blank" rel="noreferrer noopener" className="mr-2 underline">v{n + 1}</a>)}
        </p>
      )}
      {i.reviewBy && <p className="text-muted">The brand has until {new Date(i.reviewBy).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} to review it; after that it&apos;s approved and paid automatically.</p>}
      {i.disputeResolution && <p className="mt-1">Dispute resolved: {i.disputeResolution === "released" ? "you were paid" : "the brand was refunded"}. <span className="text-muted">{i.disputeNote}</span></p>}
      {canSubmit && (
        <div className="mt-3 space-y-3 rounded-md border border-line p-3">
          <TextField label="Note to the brand (optional)" value={note} onChange={setNote} />
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="label">Upload the video (MP4, MOV or WebM)</span>
              <input type="file" accept="video/mp4,video/quicktime,video/webm" className="input" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button className="btn btn-primary" disabled={busy || !file} onClick={upload}>
              {progress !== null ? `Uploading ${progress}%` : "Upload and deliver"}
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1"><TextField label="Or share a link" value={url} onChange={setUrl} placeholder="https://drive.google.com/…" /></div>
            <button className="btn" disabled={busy || !url} onClick={() => post({ action: "submit", videoUrl: url, note })}>Deliver link</button>
          </div>
        </div>
      )}
      <div className="mt-2 flex gap-2">
        {i.status === "applied" && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => post({ action: "withdraw" })}>Withdraw</button>}
        {(i.hireStatus === "submitted" || i.hireStatus === "revision_requested" || i.hireStatus === "funded") && (
          <button
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => {
              const reason = prompt("What went wrong? The UGC Market team will review it; the money stays in escrow.");
              if (reason) post({ action: "dispute", reason });
            }}
          >
            Report a problem
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
    </li>
  );
}
