"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { AreaField, ChipGroup, TextField } from "./Field";
import { PLATFORMS } from "@/lib/campaign-schema";

export type BrandProfileValues = {
  businessName: string;
  website: string;
  industry: string;
  description: string;
  logo: string;
  brandColors: string;
  audience: string;
  platforms: string[];
  location: string;
  typicalBudget: string;
  products: string;
  materials: string;
  guidelines: string;
  competitors: string;
  socialLinks: string;
};

export function BrandProfileForm({ initial, next, submitLabel }: { initial: BrandProfileValues; next: string; submitLabel: string }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof BrandProfileValues) => (x: string) => {
    setSaved(false);
    setV((p) => ({ ...p, [k]: x }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/onboarding", "PUT", v);
      setSaved(true);
      router.push(next);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-10" noValidate>
      <section className="space-y-5">
        <h2 className="text-lg font-semibold">Business</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Business name" required value={v.businessName} onChange={set("businessName")} />
          <TextField label="Website" required value={v.website} onChange={set("website")} placeholder="https://" />
          <TextField label="Business category" required value={v.industry} onChange={set("industry")} placeholder="e.g. Skincare, Fitness app, Coffee roaster" />
          <TextField label="Business location" required value={v.location} onChange={set("location")} placeholder="City, country" />
        </div>
        <AreaField label="What you sell" required value={v.description} onChange={set("description")} rows={3} hint="Your products or services in a few sentences. Every campaign builds on this." />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Logo URL" value={v.logo} onChange={set("logo")} hint="Paste a link to your logo. File uploads arrive with asset storage." />
          <TextField label="Brand colors" value={v.brandColors} onChange={set("brandColors")} placeholder="#0F172A, #F97316" />
        </div>
      </section>

      <section className="space-y-5">
        <h2 className="text-lg font-semibold">Audience and channels</h2>
        <AreaField label="Target audience" required value={v.audience} onChange={set("audience")} rows={2} placeholder="e.g. Women 25–40 with sensitive skin who want a simple routine" />
        <ChipGroup label="Primary social platforms" required options={PLATFORMS} value={v.platforms} onChange={(x) => setV((p) => ({ ...p, platforms: x }))} />
        <TextField label="Preferred campaign budget" required value={v.typicalBudget} onChange={set("typicalBudget")} placeholder="e.g. $2,000 per campaign" />
      </section>

      <details className="card p-5">
        <summary className="cursor-pointer font-medium">Optional: guidelines, materials and references</summary>
        <div className="mt-5 space-y-5">
          <AreaField label="Brand guidelines" value={v.guidelines} onChange={set("guidelines")} hint="Voice, words to avoid, visual rules." />
          <AreaField label="Key products" value={v.products} onChange={set("products")} />
          <AreaField label="Existing marketing materials or product image links" value={v.materials} onChange={set("materials")} />
          <AreaField label="Competitor references" value={v.competitors} onChange={set("competitors")} />
          <AreaField label="Your social media links" value={v.socialLinks} onChange={set("socialLinks")} rows={2} />
        </div>
      </details>

      {error && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      <div className="flex items-center gap-3">
        <button className="btn btn-primary px-5 py-2.5" disabled={busy}>{busy ? "Saving…" : submitLabel}</button>
        {saved && <span className="text-sm text-ok" role="status">Saved</span>}
      </div>
    </form>
  );
}
