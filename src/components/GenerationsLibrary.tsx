"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { ContentView } from "./StructuredContent";
import type { GenerationView } from "@/lib/generations";

const KINDS = [
  { key: "", label: "All" },
  { key: "video", label: "Videos" },
  { key: "campaign", label: "Campaign runs" },
  { key: "section", label: "Section rewrites" },
] as const;

const KIND_LABEL: Record<string, string> = { video: "Video", campaign: "Campaign run", section: "Section rewrite" };
const STATUS_LABEL: Record<string, string> = { queued: "Queued", running: "In progress", succeeded: "Done", failed: "Failed" };

type Page = { generations: GenerationView[]; nextCursor: string | null };

export function GenerationsLibrary({ initial, initialCursor, counts }: { initial: GenerationView[]; initialCursor: string | null; counts: Record<string, number> }) {
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [kind, setKind] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const first = useRef(true);

  const query = useCallback(
    (c?: string | null) => {
      const sp = new URLSearchParams();
      if (kind) sp.set("kind", kind);
      if (favorites) sp.set("favorite", "1");
      if (q.trim()) sp.set("q", q.trim());
      if (c) sp.set("cursor", c);
      return `/api/generations?${sp}`;
    },
    [kind, favorites, q],
  );

  // Refetch when filters change (debounced for the search box).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await api<Page>(query());
        setItems(r.generations);
        setCursor(r.nextCursor);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  // Keep in-progress rows fresh.
  const active = items.some((g) => g.status === "queued" || g.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      const ids = items.filter((g) => g.status === "queued" || g.status === "running").map((g) => g.id);
      const fresh = await Promise.all(ids.map((id) => api<{ generation: GenerationView }>(`/api/generations/${id}`).then((r) => r.generation).catch(() => null)));
      setItems((prev) => prev.map((g) => fresh.find((f) => f?.id === g.id) ?? g));
    }, 3000);
    return () => clearInterval(t);
  }, [active, items]);

  async function more() {
    setLoading(true);
    try {
      const r = await api<Page>(query(cursor));
      setItems((prev) => [...prev, ...r.generations]);
      setCursor(r.nextCursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function toggleFavorite(g: GenerationView) {
    setItems((prev) => prev.map((x) => (x.id === g.id ? { ...x, favorite: !g.favorite } : x)));
    try {
      await api(`/api/generations/${g.id}`, "PATCH", { favorite: !g.favorite });
    } catch (e) {
      setItems((prev) => prev.map((x) => (x.id === g.id ? { ...x, favorite: g.favorite } : x)));
      setError((e as Error).message);
    }
  }

  async function rename(g: GenerationView) {
    const title = window.prompt("Rename this generation", g.title)?.trim();
    if (!title || title === g.title) return;
    try {
      await api(`/api/generations/${g.id}`, "PATCH", { title });
      setItems((prev) => prev.map((x) => (x.id === g.id ? { ...x, title } : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(g: GenerationView) {
    if (!window.confirm(`Remove "${g.title}" from your generations? The campaign itself isn't changed.`)) return;
    try {
      await api(`/api/generations/${g.id}`, "DELETE");
      setItems((prev) => prev.filter((x) => x.id !== g.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => (
          <button key={k.key} type="button" className="chip" data-on={kind === k.key} onClick={() => setKind(k.key)}>
            {k.label}
            <span className="ml-1.5 opacity-60">{k.key ? counts[k.key] ?? 0 : total}</span>
          </button>
        ))}
        <button type="button" className="chip" data-on={favorites} onClick={() => setFavorites((f) => !f)} aria-pressed={favorites}>
          ★ Favorites
        </button>
        <input className="input ml-auto max-w-xs" type="search" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search generations" />
      </div>

      {error && <p className="mt-4 text-sm text-bad" role="alert">{error}</p>}

      {items.length === 0 ? (
        <div className="card mt-8 p-10 text-center">
          <p className="font-medium">{loading ? "Loading…" : total ? "Nothing matches these filters." : "Nothing generated yet."}</p>
          {!total && (
            <>
              <p className="mt-1 text-muted">Campaigns you generate and videos you render are saved here automatically.</p>
              <Link href="/campaigns/new" className="btn btn-primary mt-5">Create a campaign</Link>
            </>
          )}
        </div>
      ) : (
        <ul className={`mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${loading ? "opacity-60" : ""}`}>
          {items.map((g) => (
            <li key={g.id} className="card flex flex-col overflow-hidden">
              {g.kind === "video" && g.fileUrl ? (
                <video src={g.fileUrl} controls playsInline preload="metadata" className="aspect-[9/16] max-h-96 w-full bg-black object-contain" />
              ) : null}
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="eyebrow">{KIND_LABEL[g.kind] ?? g.kind}</p>
                    <h2 className="mt-1 truncate font-medium" title={g.title}>{g.title}</h2>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm text-base" onClick={() => toggleFavorite(g)} aria-pressed={g.favorite} aria-label={g.favorite ? "Unfavorite" : "Favorite"}>
                    {g.favorite ? "★" : "☆"}
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {new Date(g.createdAt).toLocaleString()}
                  {g.campaignId && g.campaignName ? (
                    <> · <Link className="hover:underline" href={`/campaigns/${g.campaignId}`}>{g.campaignName}</Link></>
                  ) : null}
                </p>
                {g.summary && <p className="mt-2 text-sm">{g.summary}</p>}
                <p className={`mt-2 text-sm ${g.status === "failed" ? "text-bad" : g.status === "succeeded" ? "text-ok" : "text-muted"}`} role={g.status === "running" ? "status" : undefined}>
                  {STATUS_LABEL[g.status] ?? g.status}
                  {(g.status === "running" || g.status === "queued") && ` · ${g.progress}%`}
                  {g.status === "failed" && g.error ? `: ${g.error}` : ""}
                  {g.seconds ? ` · ${g.seconds}s` : ""}
                </p>

                {open === g.id && g.status === "succeeded" && g.kind !== "video" && (
                  <div className="mt-3 max-h-96 overflow-auto rounded-md border border-line bg-paper p-3 text-sm">
                    <ContentView value={g.kind === "section" ? (g.output as { content?: unknown }).content : (g.output as { sections?: unknown }).sections} />
                  </div>
                )}

                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  {g.kind !== "video" && g.status === "succeeded" && (
                    <button type="button" className="btn btn-sm" onClick={() => setOpen(open === g.id ? null : g.id)} aria-expanded={open === g.id}>
                      {open === g.id ? "Hide" : "View"}
                    </button>
                  )}
                  {g.fileUrl && <a className="btn btn-sm" href={`${g.fileUrl}?download`}>Download</a>}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => rename(g)}>Rename</button>
                  <button type="button" className="btn btn-ghost btn-sm text-bad" onClick={() => remove(g)}>Remove</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {cursor && (
        <div className="mt-6 text-center">
          <button type="button" className="btn" onClick={more} disabled={loading}>{loading ? "Loading…" : "Load more"}</button>
        </div>
      )}
    </div>
  );
}
