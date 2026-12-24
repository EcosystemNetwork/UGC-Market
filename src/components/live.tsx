"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useState } from "react";
import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api as convexApi } from "../../convex/_generated/api";
import type { ProductFields } from "../../convex/firecrawl";
import { api, setLiveJobs, type JobState } from "./api";

/** Live data from Convex: job progress, the team's running jobs, unread count and product imports. */
const LiveContext = createContext<ConvexReactClient | null>(null);

/** The Convex client, or null when Convex isn't set up on this server. */
export const useLive = () => useContext(LiveContext);

export function LiveProvider({ url, children }: { url: string | null; children: React.ReactNode }) {
  const [client] = useState(() => (url ? new ConvexReactClient(url) : null));
  useEffect(() => {
    if (!client) return;
    // The browser's session cookie is exchanged for a short-lived token; Convex asks again before it expires.
    client.setAuth(async () => (await api<{ token: string }>("/api/convex/token").catch(() => null))?.token ?? null);
    setLiveJobs((jobId, onUpdate) => watch(client, jobId, onUpdate));
    return () => setLiveJobs(null);
  }, [client]);
  if (!client) return children;
  return (
    <LiveContext value={client}>
      <ConvexProvider client={client}>{children}</ConvexProvider>
    </LiveContext>
  );
}

function watch(client: ConvexReactClient, jobId: string, onUpdate: (j: JobState) => void) {
  const w = client.watchQuery(convexApi.jobs.get, { jobId });
  const read = () => {
    try {
      const j = w.localQueryResult();
      if (j) onUpdate(j);
    } catch (e) {
      console.warn("[live]", e); // the HTTP check in waitForJob carries on
    }
  };
  const stop = w.onUpdate(read);
  read();
  return stop;
}

/** Read a product page. Resolves with the fields found, or throws with a message to show. */
export async function importProduct(client: ConvexReactClient, campaignId: string, url: string): Promise<{ url: string; product: ProductFields }> {
  const id = await client.mutation(convexApi.productImports.start, { campaignId, url }).catch((e) => {
    throw new Error(e instanceof ConvexError ? String(e.data) : "Couldn't start the import. Try again.");
  });
  return new Promise((resolve, reject) => {
    const w = client.watchQuery(convexApi.productImports.get, { id });
    const end = (fn: () => void) => {
      clearTimeout(timer);
      stop();
      fn();
    };
    const read = () => {
      const r = w.localQueryResult();
      if (r?.status === "done" && r.product) end(() => resolve({ url: r.url, product: r.product! }));
      else if (r?.status === "failed") end(() => reject(new Error(r.error ?? "The import failed.")));
    };
    const timer = setTimeout(() => end(() => reject(new Error("The page took too long to read. Try again."))), 120_000);
    const stop = w.onUpdate(read);
  });
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">
      {count > 99 ? "99+" : count}<span className="sr-only"> unread</span>
    </span>
  );
}

function LiveBadge({ initial }: { initial: number }) {
  return <Badge count={useQuery(convexApi.inbox.unread) ?? initial} />;
}

/** Unread updates. `initial` is the count when the page was rendered. */
export function UnreadBadge({ initial }: { initial: number }) {
  return useLive() ? <LiveBadge initial={initial} /> : <Badge count={initial} />;
}

const KIND: Record<string, string> = { video: "Video", generate: "Campaign", rebuild: "Rebuild", section: "AI edit" };

function ActiveJobs() {
  const jobs = useQuery(convexApi.jobs.active);
  if (!jobs?.length) return null;
  return (
    <section aria-label="In progress" className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 text-xs">
      <p className="flex items-center gap-2 font-semibold">
        <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none" /> In progress
      </p>
      <ul className="mt-2.5 space-y-3">
        {jobs.map((j) => (
          <li key={j.id}>
            <Link href={`/campaigns/${j.campaignId}`} className="block text-white/75 hover:text-white">
              <span className="flex justify-between gap-2">
                <span className="truncate">{KIND[j.jobType] ?? "Job"}: {j.title}</span>
                <span className="font-mono">{j.progress}%</span>
              </span>
              <span className="mt-0.5 block truncate text-white/45">{j.stageLabel ?? "Starting…"}</span>
              <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.max(3, j.progress)}%` }} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What anyone on the team is generating right now. */
export function LiveActivity() {
  return useLive() ? <ActiveJobs /> : null;
}
