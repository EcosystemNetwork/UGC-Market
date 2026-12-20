"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

export type UpdateItem = { id: string; subject: string; body: string; link: string | null; read: boolean; createdAt: string };

export function UpdatesList({ items }: { items: UpdateItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unread = items.filter((i) => !i.read).length;

  async function mark(body: { id: string } | { all: true }) {
    setBusy(true);
    setError("");
    try {
      await api("/api/notifications", "POST", body);
      router.refresh(); // also updates the unread count in the sidebar
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function open(i: UpdateItem) {
    if (!i.read) await mark({ id: i.id });
    if (i.link) router.push(i.link);
  }

  if (items.length === 0) return <p className="mt-8 text-sm text-muted">Nothing yet. When creators apply to your paid briefs or deliver videos, you&apos;ll see it here.</p>;
  return (
    <>
      <div className="mt-6 flex items-center justify-between gap-3 text-sm">
        <p className="text-muted">{unread ? `${unread} unread` : "All read"}</p>
        {unread > 0 && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => mark({ all: true })}>Mark all read</button>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" className="flex w-full gap-3 px-4 py-3.5 text-left text-sm transition-colors hover:bg-paper" onClick={() => open(i)}>
              <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.read ? "bg-transparent" : "bg-accent"}`} />
              <span className="min-w-0 flex-1">
                <span className={i.read ? "" : "font-semibold"}>{!i.read && <span className="sr-only">Unread: </span>}{i.subject}</span>
                <span className="mt-0.5 line-clamp-3 block whitespace-pre-line text-muted">{i.body}</span>
              </span>
              <time dateTime={i.createdAt} className="shrink-0 text-xs text-muted" suppressHydrationWarning>
                {new Date(i.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </time>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
