"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "./api";

type Key = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };

/** Owners and admins create and revoke API keys for AI agents (REST and MCP). */
export function AgentKeys() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = () => api<{ keys: Key[] }>("/api/api-keys").then((r) => setKeys(r.keys)).catch((e) => setError((e as Error).message));
  useEffect(() => {
    load();
  }, []);

  return (
    <section id="agents" aria-labelledby="agents-h" className="mt-12 scroll-mt-6">
      <h2 id="agents-h" className="text-lg font-semibold tracking-tight">Agent access</h2>
      <p className="mt-1 text-sm text-muted">
        Keys let an AI agent search creators and draft briefs over MCP or REST. Agents can&apos;t publish, pay or release money: you approve those here.{" "}
        <Link href="/for-agents" className="underline">Setup guide</Link>
      </p>
      {fresh && (
        <div role="status" className="mt-4 rounded-md border border-ok/30 bg-ok/10 p-3 text-sm">
          <p className="font-medium">Copy this key now. It won&apos;t be shown again.</p>
          <code className="mt-1 block break-all font-mono">{fresh}</code>
        </div>
      )}
      <form
        className="mt-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          try {
            const r = await api<{ key: string }>("/api/api-keys", "POST", { name });
            setFresh(r.key);
            setName("");
            load();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <input className="input max-w-xs" placeholder="Key name, e.g. Claude" value={name} onChange={(e) => setName(e.target.value)} aria-label="Key name" />
        <button className="btn btn-primary">Create key</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
      {keys && keys.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-surface text-sm">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="font-medium">{k.name}</span> <code className="text-muted">{k.prefix}…</code>
                <span className="ml-2 text-xs text-muted">{k.lastUsedAt ? `last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : "never used"}</span>
              </span>
              <button
                className="btn btn-ghost btn-sm text-bad"
                onClick={async () => {
                  if (!confirm(`Revoke "${k.name}"? Agents using it stop working immediately.`)) return;
                  await api("/api/api-keys", "DELETE", { id: k.id }).catch((e) => setError((e as Error).message));
                  load();
                }}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
