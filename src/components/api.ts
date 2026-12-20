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

/** Poll a job until it finishes. */
export async function waitForJob(jobId: string, onUpdate: (j: JobState) => void): Promise<JobState> {
  for (;;) {
    const j = await api<JobState>(`/api/jobs/${jobId}`);
    onUpdate(j);
    if (j.status === "succeeded" || j.status === "failed") return j;
    await new Promise((r) => setTimeout(r, 1200));
  }
}
