"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, waitForJob } from "../api";
import { AreaField, ChipGroup, TextField } from "../Field";
import { TemplateGallery } from "./TemplateGallery";
import { PromoteField } from "../PromoteField";
import { KIND_COPY, PLATFORMS, isDigital, shortLink, type CampaignInput } from "@/lib/campaign-schema";
import { FREESTYLE_KEY, findTemplate, templateArt, templatesFor } from "@/lib/video/templates";
import type { VideoView } from "@/lib/video/view";
import { DEFAULT_VIDEO_SECONDS } from "@/lib/pricing";
import { VideoLength } from "../VideoLength";

export type StudioModel = {
  id: string;
  name: string;
  ageRange: string;
  bio: string;
  niches: string[];
  styles: { style: string; label: string; previewUrl: string }[];
  /** Why it fits this campaign; empty when not recommended. */
  reasons: string[];
};
export type StudioPick = { modelId: string; style: string };
export type StudioVoice = { key: string; label: string; summary: string; sampleUrl: string | null };

const steps = (input: CampaignInput) => ["Campaign", "Influencer", input.product.kind === "product" ? "Product" : KIND_COPY[input.product.kind].option, "Create"];

export function Studio({
  campaignId,
  initialInput,
  initialStep,
  initialTemplate,
  roster,
  initialShortlist,
  initialVideos,
  voices,
  readOnly,
  providerLabel,
  secondsLeft,
  finals = false,
  hasPackage,
}: {
  campaignId: string;
  initialInput: CampaignInput;
  initialStep: number;
  initialTemplate: string;
  roster: StudioModel[];
  initialShortlist: StudioPick[];
  initialVideos: VideoView[];
  voices: StudioVoice[];
  readOnly: boolean;
  providerLabel: string;
  secondsLeft: number;
  /** A video model is configured, so finals can be rendered (otherwise only free previews). */
  finals?: boolean;
  /** The campaign already has a generated strategy/brief/scripts package. */
  hasPackage: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [input, setInput] = useState(initialInput);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const latest = useRef(initialInput);
  const lastSaved = useRef(JSON.stringify(initialInput));

  const [shortlist, setShortlist] = useState(initialShortlist);
  const [pick, setPick] = useState<StudioPick | null>(initialShortlist.at(-1) ?? null);

  const images = useMemo(() => input.product.images.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean), [input.product.images]);

  // ---------------------------------------------------------------- autosave (step 1)
  const persist = useCallback(async () => {
    const snapshot = JSON.stringify(latest.current);
    if (snapshot === lastSaved.current) return;
    setSave("saving");
    try {
      await api(`/api/campaigns/${campaignId}`, "PATCH", { input: latest.current });
      lastSaved.current = snapshot;
      setSave("saved");
    } catch {
      setSave("error");
    }
  }, [campaignId]);

  useEffect(() => {
    latest.current = input;
    if (JSON.stringify(input) === lastSaved.current) return;
    const t = setTimeout(() => void persist(), 700);
    return () => clearTimeout(t);
  }, [input, persist]);

  function update(fn: (d: CampaignInput) => void) {
    setInput((prev) => {
      const d = structuredClone(prev);
      fn(d);
      return d;
    });
  }
  /** Server already stored this image list; keep local state in step without re-saving. */
  function syncImages(list: string[]) {
    const next = structuredClone(latest.current);
    next.product.images = list.join("\n");
    latest.current = next;
    // Only the images are known to be stored: other edits made meanwhile still need saving.
    const saved = JSON.parse(lastSaved.current) as CampaignInput;
    saved.product.images = next.product.images;
    lastSaved.current = JSON.stringify(saved);
    setInput(next);
  }

  async function go(n: number) {
    await persist(); // flush edits before another step writes to the campaign
    if (step === 1) router.refresh(); // re-rank "good fit" influencers against the new product details
    setStep(Math.min(4, Math.max(1, n)));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const { kind } = input.product;
  const hasLink = Boolean(shortLink(input.product.website));
  const done = [
    Boolean(input.product.name.trim() && input.product.description.trim()),
    Boolean(pick),
    isDigital(input.product.kind) ? hasLink : images.length > 0,
    false,
  ];

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/campaigns" className="text-sm text-muted hover:text-ink">← Campaigns</Link>
          <p className="eyebrow mt-3">Studio</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{input.config.name || input.product.name || "Untitled campaign"}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted" role="status" aria-live="polite">
            {save === "saving" ? "Saving…" : save === "saved" ? "Saved" : save === "error" ? <span className="text-bad">Not saved</span> : ""}
          </span>
          {hasPackage ? (
            <Link className="btn" href={`/campaigns/${campaignId}`}>Campaign package</Link>
          ) : (
            <Link className="btn" href={`/campaigns/${campaignId}/setup`} onClick={() => void persist()}>Full campaign package…</Link>
          )}
        </div>
      </div>

      <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="Steps">
        {steps(input).map((s, i) => {
          const n = i + 1;
          const current = step === n;
          return (
            <li key={s}>
              <button type="button" onClick={() => go(n)} aria-current={current ? "step" : undefined} className="group w-full text-left">
                <span className={`block h-1 rounded-full ${current ? "bg-accent" : done[i] ? "bg-ink" : "bg-line"}`} />
                <span className={`mt-2 flex items-center gap-1.5 text-xs sm:text-sm ${current ? "font-medium text-ink" : "text-muted group-hover:text-ink"}`}>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] ${done[i] && !current ? "bg-ink text-white" : current ? "bg-accent text-white" : "border border-line"}`}>
                    {done[i] && !current ? "✓" : n}
                  </span>
                  <span className="truncate">{s}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-8">
        {step === 1 && <CampaignStep input={input} update={update} readOnly={readOnly} onNext={() => go(2)} canNext={done[0]} />}
        {step === 2 && (
          <InfluencerStep
            campaignId={campaignId}
            roster={roster}
            shortlist={shortlist}
            pick={pick}
            readOnly={readOnly}
            nextLabel={isDigital(kind) ? `Add your ${KIND_COPY[kind].noun} →` : "Upload product →"}
            onPick={(p, list) => {
              setPick(p);
              setShortlist(list);
            }}
            onBack={() => go(1)}
            onNext={() => go(3)}
          />
        )}
        {step === 3 && (
          <ProductStep campaignId={campaignId} input={input} update={update} flush={persist} images={images} readOnly={readOnly} onImages={syncImages} onBack={() => go(2)} onNext={() => go(4)} />
        )}
        {step === 4 && (
          <CreateStep
            campaignId={campaignId}
            input={input}
            roster={roster}
            shortlist={shortlist}
            pick={pick}
            setPick={setPick}
            images={images}
            initialTemplate={initialTemplate}
            initialVideos={initialVideos}
            voices={voices}
            readOnly={readOnly}
            providerLabel={providerLabel}
            secondsLeft={secondsLeft}
            finals={finals}
            missing={
              [
                !done[0] && { what: `the ${KIND_COPY[kind].noun} name and description`, step: 1 },
                !pick && { what: "an influencer", step: 2 },
                isDigital(kind) && !hasLink && { what: `the ${KIND_COPY[kind].link.toLowerCase()}`, step: 3 },
              ].filter((m) => m !== false)
            }
            goTo={go}
            onRendered={() => router.refresh()}
          />
        )}
      </div>
    </div>
  );
}

function StepHead({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-muted">{sub}</p>
    </div>
  );
}

function StepNav({ onBack, onNext, nextLabel = "Continue", canNext = true, hint }: { onBack?: () => void; onNext: () => void; nextLabel?: string; canNext?: boolean; hint?: string }) {
  return (
    <div className="mt-10 flex items-center justify-between gap-4 border-t border-line pt-6">
      {onBack ? <button type="button" className="btn" onClick={onBack}>Back</button> : <span />}
      <div className="flex items-center gap-3">
        {hint && <span className="text-sm text-muted">{hint}</span>}
        <button type="button" className="btn btn-primary" onClick={onNext} disabled={!canNext}>{nextLabel}</button>
      </div>
    </div>
  );
}

// ==================================================================== 1. Campaign

function CampaignStep({
  input,
  update,
  readOnly,
  onNext,
  canNext,
}: {
  input: CampaignInput;
  update: (fn: (d: CampaignInput) => void) => void;
  readOnly: boolean;
  onNext: () => void;
  canNext: boolean;
}) {
  const set = (fn: (d: CampaignInput, v: string) => void) => (v: string) => update((d) => fn(d, v));
  const copy = KIND_COPY[input.product.kind];
  const digital = isDigital(input.product.kind);
  return (
    <section aria-labelledby="s1">
      <StepHead title="Start the campaign" sub="Just the essentials. The AI uses these facts in every script, so be specific." />
      <fieldset disabled={readOnly} className="space-y-5">
        <PromoteField value={input.product.kind} onChange={(k) => update((d) => (d.product.kind = k))} disabled={readOnly} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Campaign name" value={input.config.name} onChange={set((d, v) => (d.config.name = v))} placeholder="Spring launch" />
          <TextField label={copy.name} required value={input.product.name} onChange={set((d, v) => (d.product.name = v))} placeholder={digital ? "SplitEasy" : "GlowDrop Vitamin C Serum"} />
        </div>
        <AreaField
          label="What is it?"
          required
          value={input.product.description}
          onChange={set((d, v) => (d.product.description = v))}
          rows={3}
          hint={`What the ${copy.noun} is and does, in plain words.`}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <AreaField label="Key benefits" value={input.product.benefits} onChange={set((d, v) => (d.product.benefits = v))} rows={3} hint="One per line. Only facts you can stand behind." />
          <AreaField label="Who is it for?" value={input.audience.personas} onChange={set((d, v) => (d.audience.personas = v))} rows={3} placeholder={digital ? "Housemates who share bills and hate chasing each other for money" : "Busy professionals in their late 20s who want a simple skincare routine"} />
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <TextField label="Price" value={input.product.price} onChange={set((d, v) => (d.product.price = v))} placeholder={digital ? "Free, or $9/month" : "$34"} />
          <TextField label={copy.link} required={digital} value={input.product.website} onChange={set((d, v) => (d.product.website = v))} placeholder={copy.linkPlaceholder} />
          <TextField label="Call to action / offer" value={input.audience.desiredBehavior} onChange={set((d, v) => (d.audience.desiredBehavior = v))} placeholder={digital ? "Try it free today" : "Use code GLOW10 for 10% off"} />
        </div>
        <ChipGroup label="Where will it run?" options={PLATFORMS} value={input.config.platforms} onChange={(v) => update((d) => (d.config.platforms = v))} />
      </fieldset>
      <StepNav onNext={onNext} canNext={canNext} hint={canNext ? undefined : `Add the ${copy.noun} name and what it is.`} nextLabel="Choose an influencer →" />
    </section>
  );
}

// ==================================================================== 2. Influencer

function InfluencerStep({
  campaignId,
  roster,
  shortlist,
  pick,
  readOnly,
  nextLabel,
  onPick,
  onBack,
  onNext,
}: {
  campaignId: string;
  roster: StudioModel[];
  shortlist: StudioPick[];
  pick: StudioPick | null;
  readOnly: boolean;
  nextLabel: string;
  onPick: (p: StudioPick, list: StudioPick[]) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const styles = useMemo(() => {
    const seen = new Map<string, string>();
    roster.forEach((m) => m.styles.forEach((s) => seen.has(s.style) || seen.set(s.style, s.label)));
    return [...seen.entries()];
  }, [roster]);
  const [style, setStyle] = useState(pick?.style ?? styles[0]?.[0] ?? "realistic");
  const [q, setQ] = useState("");
  const [niche, setNiche] = useState("");
  const [limit, setLimit] = useState(24);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const niches = useMemo(() => {
    const count = new Map<string, number>();
    roster.forEach((m) => m.niches.forEach((n) => count.set(n, (count.get(n) ?? 0) + 1)));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n]) => n);
  }, [roster]);

  const list = roster.filter((m) => {
    if (!m.styles.some((s) => s.style === style)) return false;
    if (niche && !m.niches.includes(niche)) return false;
    const t = q.trim().toLowerCase();
    return !t || `${m.name} ${m.niches.join(" ")} ${m.bio}`.toLowerCase().includes(t);
  });
  const picked = pick ? roster.find((m) => m.id === pick.modelId) : null;

  async function choose(m: StudioModel) {
    if (readOnly) return;
    setMsg("");
    setBusy(m.id);
    try {
      await api(`/api/campaigns/${campaignId}/models`, "POST", {
        modelId: m.id,
        style,
        source: m.reasons.length ? "ai_recommended" : "brand_pick",
        ...(m.reasons.length ? { reason: m.reasons.join("; ") } : {}),
      });
      const p = { modelId: m.id, style };
      onPick(p, [...shortlist.filter((s) => !(s.modelId === p.modelId && s.style === p.style)), p]);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="s2">
      <StepHead title="Choose your influencer" sub="Every creator is an original, openly-AI character. Pick a look; you can switch per video later." />

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Look" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {styles.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={style === k}
              onClick={() => setStyle(k)}
              className={`rounded-md px-3 py-1.5 text-sm ${style === k ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <input className="input max-w-xs" type="search" placeholder="Search name or niche" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search influencers" />
      </div>
      {niches.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Filter by niche">
          <button type="button" className="chip py-1 text-xs" data-on={niche === ""} onClick={() => setNiche("")}>All niches</button>
          {niches.map((n) => (
            <button key={n} type="button" className="chip py-1 text-xs capitalize" data-on={niche === n} onClick={() => setNiche(niche === n ? "" : n)}>
              {n}
            </button>
          ))}
        </div>
      )}

      {msg && <p role="alert" className="mt-3 text-sm text-bad">{msg}</p>}

      {list.length === 0 ? (
        <p className="mt-8 text-sm text-muted">{roster.length === 0 ? "No influencers are available yet. Import the roster on the Models page." : "No influencers match. Clear the filters."}</p>
      ) : (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {list.slice(0, limit).map((m) => {
            const img = m.styles.find((s) => s.style === style)?.previewUrl;
            const selected = pick?.modelId === m.id && pick.style === style;
            const listed = shortlist.some((s) => s.modelId === m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={readOnly || busy === m.id}
                  onClick={() => choose(m)}
                  aria-pressed={selected}
                  title={m.reasons.length ? `Good fit: ${m.reasons.join("; ")}` : m.bio}
                  className={`group block w-full overflow-hidden rounded-xl border bg-surface text-left transition ${selected ? "border-accent ring-2 ring-accent" : "border-line hover:border-ink/40"}`}
                >
                  <div className="relative aspect-[3/4] bg-black/5">
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                    {img && <img src={img} alt="" loading="lazy" className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-[1.03]" />}
                    {m.reasons.length > 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-medium text-white">Good fit</span>}
                    {selected ? (
                      <span className="absolute right-1.5 top-1.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">Selected</span>
                    ) : listed ? (
                      <span className="absolute right-1.5 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium">Shortlisted</span>
                    ) : null}
                    {busy === m.id && <span className="absolute inset-0 grid place-items-center bg-white/60 text-xs">Adding…</span>}
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="truncate text-sm font-medium">{m.name}</p>
                    <p className="truncate text-xs capitalize text-muted">{m.ageRange} · {m.niches.slice(0, 2).join(", ") || "general"}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > limit && (
        <div className="mt-5 text-center">
          <button type="button" className="btn" onClick={() => setLimit((l) => l + 24)}>Show more ({list.length - limit})</button>
        </div>
      )}

      <StepNav
        onBack={onBack}
        onNext={onNext}
        canNext={Boolean(pick)}
        hint={picked ? `Selected: ${picked.name}` : "Pick an influencer."}
        nextLabel={nextLabel}
      />
    </section>
  );
}

// ==================================================================== 3. Product

function ProductStep({
  campaignId,
  input,
  update,
  flush,
  images,
  readOnly,
  onImages,
  onBack,
  onNext,
}: {
  campaignId: string;
  input: CampaignInput;
  update: (fn: (d: CampaignInput) => void) => void;
  /** Save pending edits, so an image change on the server doesn't race with them. */
  flush: () => Promise<void>;
  images: string[];
  readOnly: boolean;
  onImages: (list: string[]) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState("");
  const [drag, setDrag] = useState(false);
  const copy = KIND_COPY[input.product.kind];
  const digital = isDigital(input.product.kind);
  const linkOk = Boolean(shortLink(input.product.website));
  const shot = copy.images.toLowerCase();
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | File[]) {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (!list.length) return setMsg("Choose JPEG, PNG, WebP or GIF images.");
    setMsg("");
    setBusy(true);
    try {
      await flush();
      const form = new FormData();
      list.forEach((f) => form.append("file", f));
      const res = await fetch(`/api/campaigns/${campaignId}/product-images`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { images?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
      onImages(data.images ?? []);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function call(method: "POST" | "DELETE" | "PATCH", body: Record<string, string>) {
    setMsg("");
    setBusy(true);
    try {
      await flush();
      const r = await api<{ images: string[] }>(`/api/campaigns/${campaignId}/product-images`, method, body);
      onImages(r.images);
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="s3">
      <StepHead
        title={digital ? `Add your ${copy.noun}` : "Upload your product"}
        sub={digital ? `All it needs is a link. The presenter talks about your ${copy.noun} and the link closes the video.` : "Clear photos on a plain background work best. The primary photo appears on product shots and the end card."}
      />
      <div className="mb-6 space-y-5">
        <PromoteField value={input.product.kind} onChange={(k) => update((d) => (d.product.kind = k))} disabled={readOnly || busy} />
        {digital && (
          <fieldset disabled={readOnly || busy}>
            <TextField
              label={copy.link}
              required
              value={input.product.website}
              onChange={(v) => update((d) => (d.product.website = v))}
              placeholder={copy.linkPlaceholder}
              hint={linkOk ? `The end card will show: ${shortLink(input.product.website)}` : input.product.website.trim() ? "That doesn't look like a web address." : undefined}
            />
          </fieldset>
        )}
      </div>
      {digital && (
        <div className="mb-3">
          <h3 className="font-medium">Screenshots <span className="font-normal text-muted">(optional)</span></h3>
          <p className="mt-1 text-sm text-muted">The primary one appears beside the presenter and on the end card.</p>
        </div>
      )}

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!readOnly) void upload(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 ${digital ? "py-6" : "py-12"} text-center transition ${drag ? "border-accent bg-accent/5" : "border-line bg-surface hover:border-ink/40"} ${readOnly ? "pointer-events-none opacity-60" : ""}`}
      >
        <svg aria-hidden viewBox="0 0 24 24" className="h-8 w-8 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="font-medium">{busy ? "Uploading…" : `Drop ${shot}s here, or click to choose`}</span>
        <span className="text-xs text-muted">JPEG, PNG, WebP or GIF · up to 12 MB each · 8 max</span>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" disabled={readOnly || busy} onChange={(e) => e.target.files && upload(e.target.files)} />
      </label>

      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (link.trim() && (await call("POST", { url: link.trim() }))) setLink("");
        }}
      >
        <input className="input" type="url" placeholder="Or paste an https:// image link" value={link} onChange={(e) => setLink(e.target.value)} disabled={readOnly || busy} aria-label="Image link" />
        <button className="btn" disabled={readOnly || busy || !link.trim()}>Add</button>
      </form>

      {msg && <p role="alert" className="mt-3 text-sm text-bad">{msg}</p>}

      {images.length > 0 && (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {images.map((src, i) => (
            <li key={src} className={`overflow-hidden rounded-xl border bg-surface ${i === 0 ? "border-accent" : "border-line"}`}>
              <div className="relative aspect-square bg-[repeating-conic-gradient(#f1f0ec_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]">
                {/* eslint-disable-next-line @next/next/no-img-element -- uploads and brand-supplied links */}
                <img src={src} alt={`${copy.images} ${i + 1}`} className="h-full w-full object-contain" />
                {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">Primary</span>}
              </div>
              <div className="flex justify-between gap-1 p-1.5">
                {i > 0 ? (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={readOnly || busy} onClick={() => call("PATCH", { primary: src })}>Make primary</button>
                ) : (
                  <span />
                )}
                <button type="button" className="btn btn-ghost btn-sm text-bad" disabled={readOnly || busy} onClick={() => call("DELETE", { ref: src })} aria-label={`Remove ${shot} ${i + 1}`}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <StepNav onBack={onBack} onNext={onNext} nextLabel="Start creating →" canNext={!digital || linkOk} hint={digital ? (linkOk ? undefined : `Add your ${copy.link.toLowerCase()}.`) : images.length ? undefined : "You can skip this; videos then have no product overlay."} />
    </section>
  );
}

// ==================================================================== 4. Create

function CreateStep({
  campaignId,
  input,
  roster,
  shortlist,
  pick,
  setPick,
  images,
  initialTemplate,
  initialVideos,
  voices,
  readOnly,
  providerLabel,
  secondsLeft,
  finals,
  missing,
  goTo,
  onRendered,
}: {
  campaignId: string;
  input: CampaignInput;
  roster: StudioModel[];
  shortlist: StudioPick[];
  pick: StudioPick | null;
  setPick: (p: StudioPick) => void;
  images: string[];
  initialTemplate: string;
  initialVideos: VideoView[];
  voices: StudioVoice[];
  readOnly: boolean;
  providerLabel: string;
  secondsLeft: number;
  finals: boolean;
  missing: { what: string; step: number }[];
  goTo: (n: number) => void;
  onRendered: () => void;
}) {
  const copy = KIND_COPY[input.product.kind];
  const digital = isDigital(input.product.kind);
  const templates = templatesFor(input.product.kind);
  const [chosenTemplate, setTemplateKey] = useState(initialTemplate);
  // Some templates only suit a physical product, so an app or website falls back to the default.
  const template = templates.find((t) => t.key === chosenTemplate) ?? findTemplate("talking-head")!;
  const templateKey = template.key;
  const [prompt, setPrompt] = useState("");
  const [voice, setVoice] = useState("");
  const [chosenImage, setProductImage] = useState(images[0] ?? "");
  // Fall back to the primary photo when the chosen one was removed.
  const productImage = images.includes(chosenImage) ? chosenImage : (images[0] ?? "");
  const [videos, setVideos] = useState(initialVideos);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [seconds, setSeconds] = useState(DEFAULT_VIDEO_SECONDS);
  const [left, setLeft] = useState(secondsLeft);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const model = pick ? roster.find((m) => m.id === pick.modelId) : undefined;
  const lookImg = model?.styles.find((s) => s.style === pick?.style)?.previewUrl ?? model?.styles[0]?.previewUrl;
  const shortlisted = shortlist.map((s) => ({ ...s, m: roster.find((m) => m.id === s.modelId) })).filter((s) => s.m);
  const running = videos.find((v) => v.status === "queued" || v.status === "running");
  const voicePreset = voices.find((v) => v.key === voice);

  async function refresh() {
    const r = await api<{ videos: VideoView[]; secondsLeft: number }>(`/api/campaigns/${campaignId}/videos`);
    setVideos(r.videos);
    setLeft(r.secondsLeft);
  }

  useEffect(() => {
    if (!running) return;
    let alive = true;
    waitForJob(running.id, (j) => {
      if (!alive) return;
      setVideos((vs) => vs.map((v) => (v.id === j.id ? { ...v, status: j.status, progress: j.progress, stageLabel: j.stageLabel, error: j.error } : v)));
    })
      .then(() => {
        if (alive) {
          void refresh();
          onRendered();
        }
      })
      .catch(() => alive && setMsg("Lost contact with the server. Refresh to see the render's status."));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running?.id]);

  async function generate(preview: boolean) {
    if (!pick) return;
    setMsg("");
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaignId}/videos`, "POST", {
        templateKey,
        prompt,
        modelId: pick.modelId,
        style: pick.style,
        voice: voice || undefined,
        productImage: productImage || undefined,
        seconds,
        preview,
      });
      await refresh();
      document.getElementById("studio-videos")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const needsPrompt = templateKey === FREESTYLE_KEY && prompt.trim().length < 10;
  const blocked = readOnly || busy || Boolean(running) || missing.length > 0 || needsPrompt;

  return (
    <section aria-labelledby="s4">
      <div className="grid gap-8 lg:grid-cols-[1fr_24rem]">
        <div>
          <StepHead title="Pick a template, then prompt" sub="Templates are proven UGC formats. Your prompt fills in the angle, the message and the offer." />
          <TemplateGallery
            selected={templateKey}
            compact
            templates={templates}
            onSelect={(t) => {
              setTemplateKey(t.key);
              promptRef.current?.focus({ preventScroll: true });
            }}
          />
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="card overflow-hidden">
            <div className="flex items-center gap-4 bg-night px-5 py-4 text-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized static file */}
              <img src={templateArt(template.key)} alt="" className="h-25 w-20 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-white/70">{template.category}</p>
                <p className="mt-0.5 text-lg font-semibold">{template.name}</p>
                <p className="text-sm text-white/80">{template.tagline}</p>
              </div>
            </div>
            <div className="space-y-5 p-5">
              <details className="text-sm">
                <summary className="cursor-pointer text-muted hover:text-ink">Structure: {template.beats.length} shots</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
                  {template.beats.map((b) => <li key={b.beat}>{b.beat}</li>)}
                </ol>
              </details>

              {/* Influencer */}
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Influencer</p>
                  <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => goTo(2)}>Change</button>
                </div>
                {model ? (
                  <div className="mt-2 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                    {lookImg && <img src={lookImg} alt="" className="h-12 w-12 rounded-lg object-cover object-top" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{model.name}</p>
                      <select
                        className="mt-0.5 w-full rounded border border-line bg-surface px-1.5 py-0.5 text-xs"
                        aria-label="Look"
                        value={pick!.style}
                        disabled={readOnly}
                        onChange={(e) => setPick({ modelId: model.id, style: e.target.value })}
                      >
                        {model.styles.map((s) => <option key={s.style} value={s.style}>{s.label}</option>)}
                      </select>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn mt-2 w-full" onClick={() => goTo(2)}>Choose an influencer</button>
                )}
                {shortlisted.length > 1 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Shortlisted influencers">
                    {shortlisted.map((s) => {
                      const on = pick?.modelId === s.modelId && pick.style === s.style;
                      const src = s.m!.styles.find((x) => x.style === s.style)?.previewUrl;
                      return (
                        <li key={`${s.modelId}:${s.style}`}>
                          <button
                            type="button"
                            onClick={() => setPick({ modelId: s.modelId, style: s.style })}
                            aria-pressed={on}
                            title={`${s.m!.name}`}
                            className={`block h-9 w-9 overflow-hidden rounded-full border-2 ${on ? "border-accent" : "border-transparent opacity-70 hover:opacity-100"}`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                            {src && <img src={src} alt={s.m!.name} className="h-full w-full object-cover object-top" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Product */}
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">{digital ? copy.option : copy.images}</p>
                  <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => goTo(3)}>{digital ? "Change" : images.length ? "Manage" : "Upload"}</button>
                </div>
                {digital && <p className="mt-1 break-words text-sm text-muted">{shortLink(input.product.website) || "No link yet"}</p>}
                {images.length ? (
                  <ul className="mt-2 flex gap-1.5 overflow-x-auto">
                    {images.map((src, i) => (
                      <li key={src} className="shrink-0">
                        <button
                          type="button"
                          onClick={() => setProductImage(src)}
                          aria-pressed={productImage === src}
                          aria-label={`Use ${copy.images.toLowerCase()} ${i + 1}`}
                          className={`block h-12 w-12 overflow-hidden rounded-lg border-2 bg-white ${productImage === src ? "border-accent" : "border-line"}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- uploads */}
                          <img src={src} alt="" className="h-full w-full object-contain" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-muted">{digital ? "No screenshot. The link is shown on the end card." : "None yet. Videos will skip the product overlay."}</p>
                )}
              </div>

              {voices.length > 0 && (
                <div>
                  <label className="block text-sm">
                    <span className="font-medium">Voice</span>
                    <select className="input mt-1.5" value={voice} onChange={(e) => setVoice(e.target.value)} disabled={readOnly}>
                      <option value="">Influencer&apos;s own voice</option>
                      {voices.map((v) => <option key={v.key} value={v.key}>{v.label}: {v.summary}</option>)}
                    </select>
                  </label>
                  {voicePreset?.sampleUrl && <audio key={voicePreset.key} controls preload="none" src={voicePreset.sampleUrl} className="mt-2 h-8 w-full" aria-label={`Sample of ${voicePreset.label}`} />}
                </div>
              )}

              {/* Prompt */}
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="studio-prompt" className="text-sm font-medium">
                    Prompt{templateKey === FREESTYLE_KEY ? "" : <span className="font-normal text-muted"> (optional)</span>}
                  </label>
                  <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => setPrompt(template.example)} disabled={readOnly}>
                    Use example
                  </button>
                </div>
                <textarea
                  id="studio-prompt"
                  ref={promptRef}
                  className="input mt-1.5 min-h-28 resize-y"
                  placeholder={template.promptHint}
                  value={prompt}
                  maxLength={1200}
                  disabled={readOnly}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !blocked) void generate(true);
                  }}
                />
                <p className="mt-1 flex justify-between text-xs text-muted">
                  <span>{copy.option}: {input.product.name || "not set"}</span>
                  <span className="font-mono">{prompt.length}/1200</span>
                </p>
              </div>

              {missing.length > 0 && (
                <p className="rounded-md border border-warn/30 bg-warn/5 px-3 py-2 text-sm text-warn">
                  Add {missing.map((m) => m.what).join(" and ")} first.{" "}
                  <button type="button" className="underline" onClick={() => goTo(missing[0].step)}>Fix</button>
                </p>
              )}

              <div>
                <div className="mb-3">
                  <VideoLength seconds={seconds} onChange={setSeconds} secondsLeft={left} finals={finals} disabled={readOnly} />
                </div>
                <div className="flex gap-2">
                  <button type="button" className={`btn ${finals ? "" : "btn-accent"} flex-1 py-2.5`} disabled={blocked} onClick={() => generate(true)}>
                    {running ? "Rendering…" : busy ? "Starting…" : "Preview free"}
                  </button>
                  {finals && (
                    <button type="button" className="btn btn-accent flex-1 py-2.5" disabled={blocked || left < seconds} onClick={() => generate(false)}>
                      Generate final
                    </button>
                  )}
                </div>
                {msg && <p role="alert" className="mt-2 text-sm text-bad">{msg}</p>}
              </div>
              <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-muted">
                Every video carries an &ldquo;AI-generated&rdquo; label. The influencer presents the product and never claims personal use or results; your prompt is
                adjusted where needed and the changes are listed on the video. {providerLabel}.
              </p>
            </div>
          </div>
        </aside>
      </div>

      <div id="studio-videos" className="mt-12 scroll-mt-6">
        <h2 className="text-lg font-semibold tracking-tight">Your videos</h2>
        {videos.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing yet. Pick a template and hit Generate.</p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {videos.map((v) => (
              <VideoCard
                key={v.id}
                v={v}
                onReuse={
                  v.templateKey
                    ? () => {
                        setTemplateKey(v.templateKey!);
                        setPrompt(v.prompt ?? "");
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function VideoCard({ v, onReuse }: { v: VideoView; onReuse?: () => void }) {
  const tint = v.templateKey ? findTemplate(v.templateKey)?.tint : undefined;
  return (
    <li className="card overflow-hidden">
      {v.url ? (
        <video src={v.url} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black" />
      ) : (
        <div
          className={`flex aspect-[9/16] w-full flex-col items-center justify-center gap-3 p-5 text-center text-sm ${v.status === "failed" ? "bg-bad/5" : `bg-gradient-to-br ${tint ?? "from-zinc-700 to-zinc-950"} text-white`}`}
          role="status"
          aria-live="polite"
        >
          {v.status === "failed" ? (
            <p className="text-bad">
              {v.error ?? "The render failed."}
              <br />
              <span className="text-xs text-muted">Failed renders don&apos;t count against your quota.</span>
            </p>
          ) : (
            <>
              <span className="font-medium">{v.stageLabel ?? "Queued…"}</span>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20" aria-hidden>
                <div className="h-full rounded-full bg-white transition-all duration-500" style={{ width: `${Math.max(3, v.progress)}%` }} />
              </div>
              <span className="font-mono text-xs text-white/70">{v.progress}%</span>
            </>
          )}
        </div>
      )}
      <div className="space-y-1.5 p-3 text-sm">
        <p className="font-medium leading-tight">{v.scriptTitle ?? "Video"}</p>
        <p className="text-xs text-muted">{[v.modelName, v.style, v.seconds ? `${v.seconds}s` : null].filter(Boolean).join(" · ")}</p>
        {v.prompt && <p className="line-clamp-2 text-xs text-muted" title={v.prompt}>&ldquo;{v.prompt}&rdquo;</p>}
        {v.preview && v.url && <p className="text-xs text-muted">Free preview: still image, captions and timing.</p>}
        {v.productNote && <p className="text-xs text-muted">{v.productNote}</p>}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {v.url && <a className="btn btn-sm" href={`${v.url}?download=1`}>Download</a>}
          {onReuse && <button type="button" className="btn btn-sm" onClick={onReuse}>Reuse prompt</button>}
        </div>
        {v.adapted && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted">Script</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              {v.adapted.shots.map((s, i) => <li key={i}>{s.line}</li>)}
              <li>End card: {v.adapted.cta}</li>
            </ol>
            {v.adapted.changes.length > 0 && (
              <>
                <p className="mt-2 font-medium">Adjusted</p>
                <ul className="list-disc pl-4 text-muted">{v.adapted.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
              </>
            )}
          </details>
        )}
      </div>
    </li>
  );
}

