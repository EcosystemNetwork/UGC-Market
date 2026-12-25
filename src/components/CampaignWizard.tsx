"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "./api";
import { AreaField, ChipGroup, TextField } from "./Field";
import { GenerationProgress } from "./GenerationProgress";
import { ProductImport } from "./ProductImport";
import { PromoteField } from "./PromoteField";
import type { ProductFields } from "../../convex/firecrawl";
import {
  COMPENSATION_TYPES,
  CREATIVE_STYLES,
  DELIVERABLE_OPTIONS,
  KIND_COPY,
  OBJECTIVES,
  PLATFORMS,
  isDigital,
  missingRequired,
  type CampaignInput,
} from "@/lib/campaign-schema";

const STEPS = ["Objective", "Product", "Audience", "Configuration", "Creative", "Generate"];

type SaveState = "idle" | "saving" | "saved" | "error";

export function CampaignWizard({
  campaignId,
  initial,
  initialStep,
  hasSections,
  providerLabel,
  generationsLeft,
}: {
  campaignId: string;
  initial: CampaignInput;
  initialStep: number;
  hasSections: boolean;
  providerLabel: string;
  generationsLeft: number;
}) {
  const router = useRouter();
  const [input, setInput] = useState(initial);
  const [step, setStep] = useState(initialStep);
  const [save, setSave] = useState<SaveState>("idle");
  const [jobId, setJobId] = useState<string | null>(null);
  const [genError, setGenError] = useState("");
  const pending = useRef(false); // unsaved edits exist
  const latest = useRef(initial);
  const lastSaved = useRef(JSON.stringify(initial)); // what the server has

  const persist = useCallback(
    async (wizardStep?: number) => {
      const snapshot = JSON.stringify(latest.current);
      const changed = snapshot !== lastSaved.current;
      pending.current = false;
      if (!changed && wizardStep === undefined) return;
      setSave("saving");
      try {
        // Only send the input when it changed, so an idle tab never overwrites newer data.
        await api(`/api/campaigns/${campaignId}`, "PATCH", { ...(changed ? { input: latest.current } : {}), ...(wizardStep ? { wizardStep } : {}) });
        lastSaved.current = snapshot;
        setSave("saved");
      } catch {
        pending.current = true;
        setSave("error");
      }
    },
    [campaignId],
  );

  // Autosave: debounce edits.
  useEffect(() => {
    latest.current = input;
    if (JSON.stringify(input) === lastSaved.current) return;
    pending.current = true;
    const t = setTimeout(() => void persist(), 800);
    return () => clearTimeout(t);
  }, [input, persist]);

  // Warn before closing the tab with unsaved edits, and try to save them.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (pending.current) {
        void persist();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [persist]);

  function update(fn: (d: CampaignInput) => CampaignInput) {
    setSave("idle");
    setInput((prev) => fn(structuredClone(prev)));
  }
  const setP = <S extends "product" | "audience" | "config" | "creative">(sec: S, key: keyof CampaignInput[S]) => (v: string) =>
    update((d) => {
      (d[sec] as Record<string, unknown>)[key as string] = v;
      return d;
    });
  const setArr = <S extends "config" | "creative">(sec: S, key: keyof CampaignInput[S]) => (v: string[]) =>
    update((d) => {
      (d[sec] as Record<string, unknown>)[key as string] = v;
      return d;
    });

  /** Add what the product page said to the fields still empty. Returns the names of the fields it filled. */
  function fillProduct(found: ProductFields, url: string) {
    const names: Record<keyof ProductFields, string> = { name: "name", category: "category", price: "price", description: "description", benefits: "benefits", usps: "selling points", limitations: "limitations", images: "images" };
    // `latest` and not `input`: the person may have typed while the page was being read.
    const empty = (Object.keys(names) as (keyof ProductFields)[]).filter((k) => found[k] && !latest.current.product[k].trim());
    update((d) => {
      for (const k of empty) if (!d.product[k].trim()) d.product[k] = found[k];
      d.product.website = url;
      return d;
    });
    return empty.map((k) => names[k]);
  }

  async function go(n: number) {
    const next = Math.min(6, Math.max(1, n));
    setStep(next);
    window.scrollTo({ top: 0 });
    latest.current = input;
    await persist(next);
  }

  async function generate() {
    setGenError("");
    latest.current = input;
    await persist();
    try {
      const r = await api<{ jobId: string }>(`/api/campaigns/${campaignId}/generate`, "POST");
      setJobId(r.jobId);
    } catch (e) {
      setGenError((e as Error).message);
    }
  }

  const missing = missingRequired(input);
  const { kind } = input.product;
  const copy = KIND_COPY[kind];
  const digital = isDigital(kind);

  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="eyebrow">New campaign</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{input.config.name || input.product.name || "Untitled campaign"}</h1>
        </div>
        <p className="text-sm text-muted" role="status" aria-live="polite">
          {save === "saving" ? "Saving…" : save === "saved" ? "All changes saved" : save === "error" ? <span className="text-bad">Not saved. Retrying on next change.</span> : ""}
        </p>
      </div>

      <ol className="mt-8 grid grid-cols-6 gap-1.5" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => go(i + 1)}
              aria-current={step === i + 1 ? "step" : undefined}
              className="group w-full text-left"
            >
              <span className={`block h-1 rounded-full ${i + 1 <= step ? "bg-ink" : "bg-line"}`} />
              <span className={`mt-2 hidden text-xs sm:block ${step === i + 1 ? "font-medium text-ink" : "text-muted group-hover:text-ink"}`}>
                {i + 1}. {s}
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className="mt-10 space-y-6">
        {step === 1 && (
          <>
            <StepTitle title="What should this campaign achieve?" sub="Pick one or more. The first one leads the creative strategy." />
            <ChipGroup label="Campaign objectives" required options={OBJECTIVES} value={input.objectives} onChange={(v) => update((d) => ({ ...d, objectives: v }))} />
          </>
        )}

        {step === 2 && (
          <>
            <StepTitle title={`The ${copy.noun}`} sub="Specifics make better scripts. Limitations keep creators from overclaiming." />
            <PromoteField value={kind} onChange={(k) => update((d) => { d.product.kind = k; return d; })} />
            <ProductImport campaignId={campaignId} kind={kind} initialUrl={input.product.website} onProduct={fillProduct} />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label={copy.name} required value={input.product.name} onChange={setP("product", "name")} />
              <TextField label="Category" value={input.product.category} onChange={setP("product", "category")} />
              <TextField label={copy.link} required={digital} value={input.product.website} onChange={setP("product", "website")} placeholder={copy.linkPlaceholder} hint={digital ? "Shown at the end of every video." : undefined} />
              <TextField label="Price" value={input.product.price} onChange={setP("product", "price")} placeholder={digital ? "Free, or $9/month" : "$34"} />
            </div>
            <AreaField label={digital ? "What is it and what does it do?" : "Product description"} required value={input.product.description} onChange={setP("product", "description")} />
            <AreaField label="Benefits" value={input.product.benefits} onChange={setP("product", "benefits")} hint="One per line." />
            <AreaField label="Unique selling propositions" value={input.product.usps} onChange={setP("product", "usps")} hint="What makes it different. One per line." />
            <AreaField label="Limitations" value={input.product.limitations} onChange={setP("product", "limitations")} hint="Anything creators must not imply, e.g. 'not suitable for children', 'results vary'." />
            <AreaField label={digital ? "Screenshot links (optional)" : "Product image links"} value={input.product.images} onChange={setP("product", "images")} rows={2} hint={digital ? "One image URL per line. Videos show the first one while the presenter talks; without one they use only the link." : "One URL per line."} />
          </>
        )}

        {step === 3 && (
          <>
            <StepTitle title="Who is it for?" sub="Prefilled from your brand profile. Narrow it for this campaign." />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Age range" value={input.audience.ageRange} onChange={setP("audience", "ageRange")} placeholder="25–40" />
              <TextField label="Geographic targeting" value={input.audience.geography} onChange={setP("audience", "geography")} />
            </div>
            <AreaField label="Target demographics" value={input.audience.demographics} onChange={setP("audience", "demographics")} rows={2} />
            <AreaField label="Customer personas" value={input.audience.personas} onChange={setP("audience", "personas")} rows={2} />
            <AreaField label="Interests" value={input.audience.interests} onChange={setP("audience", "interests")} rows={2} />
            <AreaField label="Customer problems" value={input.audience.problems} onChange={setP("audience", "problems")} hint="The pains your product solves. These become hooks." />
            <AreaField label="Desired audience behavior" value={input.audience.desiredBehavior} onChange={setP("audience", "desiredBehavior")} rows={2} placeholder="e.g. Visit the product page and use code FIRST10" />
          </>
        )}

        {step === 4 && (
          <>
            <StepTitle title="Campaign setup" sub="Budget, creators, deliverables, dates and pay." />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Campaign name" required value={input.config.name} onChange={setP("config", "name")} />
              <TextField label="Budget" value={input.config.budget} onChange={setP("config", "budget")} placeholder="$2,500" />
              <TextField label="Number of creators" type="number" value={input.config.creatorCount} onChange={setP("config", "creatorCount")} />
              <TextField label="Campaign duration" value={input.config.duration} onChange={setP("config", "duration")} placeholder="4 weeks" />
              <TextField label="Application deadline" type="date" value={input.config.applicationDeadline} onChange={setP("config", "applicationDeadline")} />
              <TextField label="Content submission deadline" type="date" value={input.config.submissionDeadline} onChange={setP("config", "submissionDeadline")} />
            </div>
            <ChipGroup label="Social platforms" required options={PLATFORMS} value={input.config.platforms} onChange={setArr("config", "platforms")} />
            <ChipGroup label="Desired deliverables" options={DELIVERABLE_OPTIONS} value={input.config.deliverables} onChange={setArr("config", "deliverables")} />
            <ChipGroup label="Compensation" required single options={COMPENSATION_TYPES} value={input.config.compensationType ? [input.config.compensationType] : []} onChange={(v) => setP("config", "compensationType")(v[0] ?? "")} />
            <AreaField label="Compensation details" value={input.config.compensationNotes} onChange={setP("config", "compensationNotes")} rows={2} placeholder="e.g. $300 per video plus the product; 10% affiliate commission" />
          </>
        )}

        {step === 5 && (
          <>
            <StepTitle title="Creative direction" sub="Mix styles to get a spread of angles across creators." />
            <ChipGroup label="Styles" options={CREATIVE_STYLES} value={input.creative.styles} onChange={setArr("creative", "styles")} />
            <AreaField label="Reference content" value={input.creative.references} onChange={setP("creative", "references")} hint="Links to videos you like, one per line." />
            <AreaField label="Creative instructions" value={input.creative.instructions} onChange={setP("creative", "instructions")} rows={4} placeholder="Anything else: must-show features, words to avoid, mood…" />
          </>
        )}

        {step === 6 && (
          <>
            <StepTitle title={hasSections ? "Regenerate the campaign" : "Generate the campaign"} sub="Nine stages build the strategy, brief, concepts, scripts, shot list, deliverables, recruitment kit and quality check." />
            <Review input={input} onEdit={go} />
            {missing.length > 0 ? (
              <div className="rounded-md border border-warn/30 bg-warn/5 p-4 text-sm">
                <p className="font-medium text-warn">Fill these in before generating:</p>
                <ul className="mt-2 list-disc pl-5 text-muted">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            ) : jobId ? (
              <GenerationProgress
                jobId={jobId}
                onDone={(ok) => {
                  if (ok) router.push(`/campaigns/${campaignId}`);
                }}
                onRetry={generate}
              />
            ) : (
              <div className="card space-y-4 p-5">
                {hasSections && (
                  <p className="text-sm text-muted">
                    This creates new versions of every section that isn&apos;t approved. Approved sections stay as they are; earlier versions stay in each section&apos;s history.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-4">
                  <button className="btn btn-accent px-5 py-2.5" onClick={generate} disabled={generationsLeft <= 0}>
                    {hasSections ? "Regenerate campaign" : "Generate campaign"}
                  </button>
                  <span className="text-sm text-muted">
                    Included in your plan ({generationsLeft} left this month) · {providerLabel}
                  </span>
                </div>
                {generationsLeft <= 0 && (
                  <p className="text-sm text-bad">
                    You&apos;ve reached this month&apos;s campaign limit. <Link className="underline" href="/billing">Upgrade for more</Link>.
                  </p>
                )}
                {genError && <p role="alert" className="text-sm text-bad">{genError}</p>}
              </div>
            )}
          </>
        )}
      </div>

      {!jobId && (
        <div className="mt-10 flex items-center justify-between border-t border-line pt-6">
          <button type="button" className="btn" onClick={() => go(step - 1)} disabled={step === 1}>Back</button>
          {hasSections && step < 6 && (
            <Link className="text-sm text-muted underline" href={`/campaigns/${campaignId}`} onClick={() => { latest.current = input; void persist(); }}>Back to workspace</Link>
          )}
          {step < 6 && <button type="button" className="btn btn-primary" onClick={() => go(step + 1)}>Continue</button>}
        </div>
      )}
    </div>
  );
}

function StepTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <div>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-muted">{sub}</p>
    </div>
  );
}

function Review({ input, onEdit }: { input: CampaignInput; onEdit: (n: number) => void }) {
  const rows: [string, string, number][] = [
    ["Objectives", input.objectives.join(", "), 1],
    [KIND_COPY[input.product.kind].option, [input.product.name, isDigital(input.product.kind) && input.product.website, input.product.price].filter(Boolean).join(" · "), 2],
    ["Audience", [input.audience.ageRange, input.audience.demographics || input.audience.personas].filter(Boolean).join(" · "), 3],
    ["Platforms", input.config.platforms.join(", "), 4],
    ["Creators / budget", [input.config.creatorCount && `${input.config.creatorCount} creators`, input.config.budget].filter(Boolean).join(" · "), 4],
    ["Compensation", input.config.compensationType, 4],
    ["Styles", input.creative.styles.join(", "), 5],
  ];
  return (
    <dl className="card divide-y divide-line">
      {rows.map(([k, v, n]) => (
        <div key={k} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
          <dt className="w-40 shrink-0 text-muted">{k}</dt>
          <dd className="flex-1">{v || <span className="text-muted">-</span>}</dd>
          <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => onEdit(n)}>Edit</button>
        </div>
      ))}
    </dl>
  );
}
