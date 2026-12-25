import "server-only";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import { convexUrl, serviceToken } from "./convex-auth";
import { db } from "./db";
import { stageLabel } from "./job-stages";

/**
 * Copies job progress and unread counts to Convex, which pushes them to open browsers. Postgres stays the
 * record: a failed copy is logged and ignored, and browsers check the job over HTTP now and then as well.
 */

let client: { url: string; http: ConvexHttpClient; renewAt: number } | null = null;

async function convex(url: string) {
  if (client?.url !== url || Date.now() > client.renewAt) {
    const http = new ConvexHttpClient(url, { logger: false });
    http.setAuth(await serviceToken());
    client = { url, http, renewAt: Date.now() + 8 * 60_000 };
  }
  return client.http;
}

/** One at a time and in order. Never blocks or fails the work being reported. */
let queue: Promise<unknown> = Promise.resolve();
function send(what: string, fn: (http: ConvexHttpClient) => Promise<unknown>) {
  const url = convexUrl();
  if (!url) return;
  queue = queue
    .then(async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("timed out")), 5000)));
      await Promise.race([convex(url).then(fn), late]).finally(() => clearTimeout(timer));
    })
    .catch((e) => console.error("[live]", what, (e as Error).message));
}

/** Resolves when everything sent so far has been delivered or dropped. */
export const flushLive = () => queue;

type Status = "queued" | "running" | "succeeded" | "failed";

/** Call after changing a job. Reads the job again, so the copy is always its latest state. */
export function publishJob(jobId: string) {
  send(`job ${jobId}`, async (http) => {
    const job = await db.aIJob.findUnique({ where: { id: jobId }, include: { campaign: { select: { name: true } } } });
    if (!job) return;
    await http.mutation(api.jobs.publish, {
      jobId: job.id,
      orgId: job.organizationId,
      campaignId: job.campaignId,
      title: job.campaign.name || "Untitled campaign",
      jobType: job.jobType,
      status: job.status as Status,
      stage: job.stage,
      stageLabel: stageLabel(job.jobType, job.stage),
      progress: job.progress,
      error: job.errorMessage,
      provider: job.provider,
    });
  });
}

/** Call after a user's notifications change. */
export function publishUnread(userId: string) {
  send("unread count", async (http) => {
    const unread = await db.notification.count({ where: { userId, readAt: null } });
    await http.mutation(api.inbox.publish, { userId, unread });
  });
}
