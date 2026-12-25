"use client";
import { useState } from "react";
import type { ProductFields } from "../../convex/firecrawl";
import { KIND_COPY, isDigital, type ProductKind } from "@/lib/campaign-schema";
import { importProduct, useLive } from "./live";

/** Fill the product step from the brand's own product page, app page or website. Hidden when Convex isn't set up. */
export function ProductImport({ campaignId, kind, initialUrl, onProduct }: { campaignId: string; kind: ProductKind; initialUrl: string; onProduct: (product: ProductFields, url: string) => string[] }) {
  const live = useLive();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!live) return null;

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await importProduct(live!, campaignId, url);
      const filled = onProduct(r.product, r.url);
      setMsg({ ok: true, text: filled.length ? `Filled in: ${filled.join(", ")}. Check every claim before you generate.` : "Page read. Everything it had was already filled in, so nothing changed." });
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={run} className="card p-5">
      <label htmlFor="product-import" className="label">Start from your {isDigital(kind) ? `${KIND_COPY[kind].noun}'s page` : "product page"}</label>
      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
        <input id="product-import" className="input flex-1" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={isDigital(kind) ? "https://yoursite.com" : "https://yourstore.com/products/…"} aria-describedby="product-import-h" required />
        <button className="btn btn-primary shrink-0" disabled={busy || !url.trim()}>{busy ? "Reading the page…" : "Import"}</button>
      </div>
      <p id="product-import-h" className="hint">Fills in the empty fields below. Anything you&apos;ve typed stays.</p>
      <p role={msg && !msg.ok ? "alert" : "status"} className={`text-sm ${msg ? "mt-2" : ""} ${msg && !msg.ok ? "text-bad" : ""}`}>{msg?.text}</p>
    </form>
  );
}
