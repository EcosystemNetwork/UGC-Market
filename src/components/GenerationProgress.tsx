"use client";
import { useEffect, useState } from "react";
import { waitForJob, type JobState } from "./api";

export function GenerationProgress({ jobId, onDone, onRetry }: { jobId: string; onDone: (ok: boolean) => void; onRetry?: () => void }) {
  const [job, setJob] = useState<JobState | null>(null);
  const [lost, setLost] = useState(false);

  useEffect(() => {
    let alive = true;
    waitForJob(jobId, (j) => alive && setJob(j))
      .then((j) => alive && onDone(j.status === "succeeded"))
      .catch(() => alive && setLost(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  if (lost) return <p role="alert" className="text-sm text-bad">Lost contact with the server. Refresh the page; generated sections are saved as each stage finishes.</p>;

  const failed = job?.status === "failed";
  const pct = job?.progress ?? 0;
  return (
    <div className="card p-5" role="status" aria-live="polite">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{failed ? "Generation stopped" : job?.status === "succeeded" ? "Done. Opening the workspace…" : job?.stageLabel ?? "Queued…"}</span>
        <span className="font-mono text-muted">{pct}%</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" aria-hidden>
        <div className={`h-full rounded-full transition-all duration-500 ${failed ? "bg-bad" : "bg-accent"}`} style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      {failed && (
        <div className="mt-4 space-y-3 text-sm">
          <p className="text-bad">{job?.error}</p>
          <p className="text-muted">Sections finished before the error are saved. This attempt doesn&apos;t count against your monthly limit.</p>
          {onRetry && <button className="btn btn-primary" onClick={onRetry}>Retry</button>}
        </div>
      )}
    </div>
  );
}
