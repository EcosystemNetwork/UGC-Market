"use client";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T = Record<string, unknown>>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error || `Request failed (${res.status})`, res.status);
  return data as T;
}

export type JobState = { id: string; status: string; stage: string | null; stageLabel: string | null; progress: number; error: string | null; provider: string | null };

type Subscribe = (jobId: string, onUpdate: (j: JobState) => void) => () => void;
let subscribe: Subscribe | null = null;
/** Set by LiveProvider when job progress is pushed from Convex. */
export function setLiveJobs(fn: Subscribe | null) {
  subscribe = fn;
}

const ended = (j: JobState) => j.status === "succeeded" || j.status === "failed";

/**
 * Follow a job until it finishes. With Convex, progress is pushed and the server is only asked now and
 * then in case an update was missed; without it, the server is polled.
 */
export async function waitForJob(jobId: string, onUpdate: (j: JobState) => void): Promise<JobState> {
  let last: JobState | undefined;
  let wake = () => {};
  const take = (j: JobState) => {
    // The two sources can disagree for a moment: never step back.
    if (last && (ended(last) || (!ended(j) && j.progress < last.progress))) return;
    last = j;
    onUpdate(j);
    if (ended(j)) wake();
  };
  const live = Boolean(subscribe);
  const stop = subscribe?.(jobId, take);
  try {
    for (;;) {
      take(await api<JobState>(`/api/jobs/${jobId}`));
      if (last && ended(last)) return last;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, live ? 10_000 : 1200);
        wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
      if (last && ended(last)) return last;
    }
  } finally {
    stop?.();
  }
}
