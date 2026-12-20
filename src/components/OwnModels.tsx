"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { AreaField, ChipGroup, TextField } from "./Field";
import { CREATIVE_STYLES, PLATFORMS } from "@/lib/campaign-schema";
import { MODEL_AGE_RANGES, MODEL_STYLES, styleLabel } from "@/lib/models";

export type OwnModel = {
  id: string;
  name: string;
  ageRange: string;
  status: string;
  realPerson: boolean;
  consentUrl: string | null;
  styles: { style: string; previewUrl: string }[];
};

const RIGHTS = "I have the rights to use these images in ads, and anyone shown is an adult.";
const ACCEPT = "image/jpeg,image/png,image/webp";

async function send(url: string, form: FormData) {
  const res = await fetch(url, { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
}

/** The organization's own uploaded models: list, upload form, and per-model styles, pause and remove. */
export function OwnModels({ models, readOnly }: { models: OwnModel[]; readOnly: boolean }) {
  const [adding, setAdding] = useState(false);
  return (
    <section aria-labelledby="own-h" className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="own-h" className="text-lg font-semibold tracking-tight">Your models</h2>
          <p className="mt-1 text-sm text-muted">Only your team can see and use these.</p>
        </div>
        {!readOnly && !adding && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Upload a model</button>}
      </div>
      {adding && <UploadForm onClose={() => setAdding(false)} />}
      {models.length > 0 ? (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {models.map((m) => <OwnModelCard key={m.id} model={m} readOnly={readOnly} />)}
        </ul>
      ) : (
        !adding && <p className="mt-4 text-sm text-muted">No uploaded models yet.</p>
      )}
    </section>
  );
}

function UploadForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", ageRange: "", bio: "", look: "", niches: "", languages: "English" });
  const [origin, setOrigin] = useState("");
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [tone, setTone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg("");
    // File inputs and checkboxes come from the form itself; the rest is controlled state.
    const form = new FormData(e.currentTarget);
    for (const [k, v] of Object.entries(f)) form.set(k, v);
    platforms.forEach((p) => form.append("platforms", p));
    tone.forEach((t) => form.append("tone", t));
    if (!MODEL_STYLES.some((s) => (form.get(`image_${s.key}`) as File | null)?.size)) return setMsg("Add an image for at least one style.");
    setBusy(true);
    try {
      await send("/api/models", form);
      router.refresh();
      onClose();
    } catch (err) {
      setMsg((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mt-4 space-y-5 p-5">
      <fieldset>
        <legend className="label">Who is this? <span className="text-accent" aria-hidden>*</span></legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {[["synthetic", "An AI or drawn character"], ["real_person", "A real person"]].map(([v, label]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="radio" name="origin" value={v} required checked={origin === v} onChange={() => setOrigin(v)} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      {origin === "real_person" && (
        <label className="block text-sm">
          <span className="label">Signed consent <span className="text-accent" aria-hidden>*</span></span>
          <input type="file" name="consent" required accept={`application/pdf,${ACCEPT}`} className="input" />
          <span className="hint block">A release signed by this person that allows AI-generated videos of them in ads. PDF or photo, up to 12 MB.</span>
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Name" required value={f.name} onChange={set("name")} />
        <label className="block">
          <span className="label">Age range <span className="text-accent" aria-hidden>*</span></span>
          <select className="input" required value={f.ageRange} onChange={(e) => set("ageRange")(e.target.value)}>
            <option value="">Choose</option>
            {MODEL_AGE_RANGES.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <TextField label="Niches" hint="Separate with commas. Used to match campaigns." placeholder="skincare, fitness" value={f.niches} onChange={set("niches")} />
        <TextField label="Languages" hint="Separate with commas." value={f.languages} onChange={set("languages")} />
      </div>
      <AreaField label="About" hint="Personality and background. Scripts are written to fit this." value={f.bio} onChange={set("bio")} />
      <TextField label="Look" placeholder="Short dark hair, denim jacket" value={f.look} onChange={set("look")} />
      <ChipGroup label="Platforms" options={PLATFORMS} value={platforms} onChange={setPlatforms} />
      <ChipGroup label="Tone" options={CREATIVE_STYLES} value={tone} onChange={setTone} />
      <fieldset>
        <legend className="label">Images by style <span className="text-accent" aria-hidden>*</span></legend>
        <p className="hint">Add at least one; you can add the others later. The model can be used in each style that has an image. Upright portraits work best: JPEG, PNG or WebP, up to 12 MB each.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {MODEL_STYLES.map((s) => (
            <label key={s.key} className="block text-sm">
              {s.label}
              <input type="file" name={`image_${s.key}`} accept={ACCEPT} className="input mt-1" />
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="rights" value="yes" required className="mt-1" /> {RIGHTS}
      </label>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy}>{busy ? "Uploading…" : "Save model"}</button>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
      {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
    </form>
  );
}

function OwnModelCard({ model: m, readOnly }: { model: OwnModel; readOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [style, setStyle] = useState<string>(MODEL_STYLES.find((s) => !m.styles.some((x) => x.style === s.key))?.key ?? "realistic");
  const paused = m.status === "paused";

  async function run(fn: () => Promise<unknown>) {
    setMsg("");
    setBusy(true);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="card flex flex-col gap-3 p-4 text-sm">
      <div>
        <h3 className="font-semibold">{m.name}</h3>
        <p className="text-xs text-muted">
          Age {m.ageRange} · {m.realPerson ? "Real person" : "AI character"}{paused ? " · Paused" : ""}
          {m.consentUrl && <> · <a href={m.consentUrl} target="_blank" rel="noreferrer" className="underline">Consent</a></>}
        </p>
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {m.styles.map((s) => (
          <li key={s.style}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private upload served by the app */}
            <img src={s.previewUrl} alt={`${m.name}, ${styleLabel(s.style)}`} loading="lazy" className="aspect-square w-full rounded-md object-cover object-top" />
            <p className="mt-1 text-center text-xs text-muted">{styleLabel(s.style)}</p>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <>
          <details className="mt-auto">
            <summary className="cursor-pointer">Add or replace a style</summary>
            <form
              className="mt-2 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const el = e.currentTarget;
                const raw = new FormData(el);
                const form = new FormData();
                form.set(`image_${style}`, raw.get("image") as File);
                form.set("rights", String(raw.get("rights") ?? ""));
                void run(async () => {
                  await send(`/api/models/${m.id}`, form);
                  el.reset();
                });
              }}
            >
              <select className="input" aria-label="Style" value={style} onChange={(e) => setStyle(e.target.value)}>
                {MODEL_STYLES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <input type="file" name="image" required accept={ACCEPT} aria-label="Image" className="input" />
              <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="rights" value="yes" required className="mt-0.5" /> {RIGHTS}</label>
              <button className="btn btn-sm" disabled={busy}>{busy ? "Saving…" : "Save image"}</button>
            </form>
          </details>
          <div className="flex gap-2">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => api(`/api/models/${m.id}`, "PATCH", { status: paused ? "active" : "paused" }))}>
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Remove ${m.name}? Their images are deleted and they leave all shortlists. Finished videos stay.`)) void run(() => api(`/api/models/${m.id}`, "DELETE"));
              }}
            >
              Remove
            </button>
          </div>
        </>
      )}
      {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
    </li>
  );
}
