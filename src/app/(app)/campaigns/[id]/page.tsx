import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireCtx, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { currentScript, staleSections } from "@/lib/selections";
import { normalizeInput, statusLabel } from "@/lib/campaign-schema";
import { providerLabel } from "@/lib/ai/provider";
import { CampaignWorkspace } from "@/components/CampaignWorkspace";
import { VideosPanel, type PresenterOption } from "@/components/VideosPanel";
import { CastingPanel, type CastingPick, type ShortlistEntry } from "@/components/CastingPanel";
import { MODEL_STYLE_KEYS, jsonStrings, recommendModels, styleLabel } from "@/lib/models";
import { getUsage } from "@/lib/plans";
import { finalsAvailable, getVideoProvider, videoProviderLabel } from "@/lib/video/provider";
import { toVideo } from "@/lib/video/view";
import { getVoiceEngine } from "@/lib/voice/elevenlabs";
import { availablePresets } from "@/lib/voice/presets";
import { BriefPanel } from "@/components/BriefPanel";
import { brandBriefView } from "@/lib/marketplace/views";
import { briefDefaults, confirmCheckout } from "@/lib/marketplace/service";
import { feeBps } from "@/lib/marketplace/fees";
import { paymentsMode } from "@/lib/marketplace/stripe";

export default async function CampaignPage({ params, searchParams }: PageProps<"/campaigns/[id]">) {
  const ctx = await requireCtx();
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) notFound();
  const secs = await currentSections(c.id);
  const choice = await currentScript(c.id, secs);
  const lastJob = await db.aIJob.findFirst({ where: { campaignId: c.id, jobType: "generate" }, orderBy: { createdAt: "desc" } });
  // Back from Stripe Checkout: confirm the escrow payment without waiting for the webhook.
  const paid = (await searchParams).paid;
  if (typeof paid === "string") await confirmCheckout(ctx.org.id, paid).catch(() => {});
  const briefRow = await db.brief.findUnique({ where: { campaignId: c.id } });
  const brief = briefRow ? await brandBriefView(briefRow.id) : null;
  const draft = briefDefaults(c);
  const mode = paymentsMode();
  // No campaign package yet: wizard drafts past step 1 continue the wizard; everything else opens the Studio.
  // A campaign with a brief (e.g. one an AI agent drafted for approval) stays here so the brief can be reviewed.
  if (Object.keys(secs).length === 0 && !lastJob && !briefRow) redirect(c.wizardStep > 1 ? `/campaigns/${c.id}/setup` : `/campaigns/${c.id}/studio`);

  const input = normalizeInput(c.input);
  const running = lastJob && (lastJob.status === "queued" || lastJob.status === "running") ? lastJob.id : null;
  const fmtDate = (d: Date | null) => (d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "-");

  const facts: [string, string][] = [
    ["Objective", input.objectives.join(", ") || "-"],
    ["Budget", c.budget != null ? `$${c.budget.toLocaleString()}` : input.config.budget || "-"],
    ["Creators", c.creatorCount != null ? String(c.creatorCount) : "-"],
    ["Platforms", input.config.platforms.join(", ") || "-"],
    ["Applications close", fmtDate(c.applicationDeadline)],
    ["Submissions due", fmtDate(c.submissionDeadline)],
  ];

  const sections = Object.fromEntries(
    Object.entries(secs).map(([k, s]) => [k, { version: s!.version, content: s!.content, approved: s!.approved, source: s!.source, createdAt: s!.createdAt.toISOString() }]),
  );

  const scripts = ((secs.scripts?.content as { scripts?: { title: string; scenes: unknown[] }[] } | undefined)?.scripts ?? []).map((s) => ({
    title: s.title,
    scenes: Array.isArray(s.scenes) ? s.scenes.length : 0,
  }));
  const [roster, shortlistRows, videoJobs, usage] = await Promise.all([
    db.ugcModel.findMany({
      where: { status: "active", OR: [{ isCore: true }, { ownerOrgId: ctx.org.id }], NOT: { origin: "real_person", consentRef: null } },
      orderBy: [{ isCore: "desc" }, { coreRank: "asc" }, { name: "asc" }],
      include: { styles: { where: { status: "ready", previewUrl: { not: null } } } },
    }),
    db.campaignModel.findMany({ where: { campaignId: c.id, status: { in: ["proposed", "booked"] } }, orderBy: { createdAt: "asc" } }),
    db.aIJob.findMany({ where: { campaignId: c.id, jobType: "video" }, orderBy: { createdAt: "desc" }, take: 30 }),
    getUsage(ctx.org.id),
  ]);
  const byStyleOrder = <T extends { style: string }>(a: T, b: T) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never);
  const styleOpts = (m: (typeof roster)[number]) =>
    [...m.styles].sort(byStyleOrder).map((st) => ({ style: st.style, label: styleLabel(st.style), previewUrl: st.previewUrl! }));
  const rosterById = new Map(roster.map((m) => [m.id, m]));

  // Deterministic best fits for this campaign; only models with at least one ready style are included.
  const ranked = recommendModels(
    roster
      .filter((m) => m.styles.length > 0)
      .map((m) => ({ ...m, languages: jsonStrings(m.languages), niches: jsonStrings(m.niches), platforms: jsonStrings(m.platforms), tone: jsonStrings(m.tone) })),
    input,
    { limit: 6 },
  );
  const recommendations: CastingPick[] = ranked.map(({ model, reasons }) => ({
    id: model.id,
    name: model.name,
    reasons,
    styles: styleOpts(rosterById.get(model.id)!),
  }));
  const shortlist: ShortlistEntry[] = shortlistRows.flatMap((r) => {
    const m = rosterById.get(r.modelId);
    if (!m) return []; // model was paused/retired since it was shortlisted
    return [{
      modelId: r.modelId,
      name: m.name,
      style: r.style,
      styleLabel: styleLabel(r.style),
      previewUrl: m.styles.find((st) => st.style === r.style)?.previewUrl ?? null,
      source: r.source,
    }];
  });

  // Presenter picker order: shortlisted, then recommended, then the rest of the roster.
  const rank = new Map<string, number>();
  shortlist.forEach((s, i) => rank.has(s.modelId) || rank.set(s.modelId, i));
  recommendations.forEach((r, i) => rank.has(r.id) || rank.set(r.id, 1000 + i));
  const presenters: PresenterOption[] = roster
    .map((m) => ({ id: m.id, name: m.name, niches: jsonStrings(m.niches), styles: styleOpts(m) }))
    .filter((m) => m.styles.length > 0)
    .sort((a, b) => (rank.get(a.id) ?? 10000) - (rank.get(b.id) ?? 10000)); // stable sort keeps roster order for the rest
  let centsPerSecond = 0;
  try {
    centsPerSecond = getVideoProvider().centsPerSecond;
  } catch {}

  return (
    <div className="px-6 py-8">
      <Link href="/campaigns" className="no-print text-sm text-muted hover:text-ink">← Campaigns</Link>
      <div className="mt-3 flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-xs">{statusLabel(c.status)}</span>
        <Link href={`/campaigns/${c.id}/studio`} className="btn btn-accent btn-sm no-print ml-auto">Open Studio</Link>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
        {facts.map(([k, v]) => (
          <div key={k} className="bg-surface px-4 py-3">
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="mt-0.5 truncate text-sm font-medium" title={v}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6">
        <CampaignWorkspace
          campaign={{ id: c.id, name: c.name, status: c.status }}
          sections={sections}
          script={choice && { index: choice.index, title: choice.script.title, stale: staleSections(secs, choice).map((key) => ({ key, approved: secs[key]!.approved })) }}
          runningJobId={running}
          lastError={lastJob?.status === "failed" ? lastJob.errorMessage : null}
          readOnly={!canEdit(ctx)}
          providerLabel={providerLabel()}
        />
      </div>
      <div className="no-print">
        <BriefPanel
          campaignId={c.id}
          brief={brief}
          draft={{ ...draft, applicationDeadline: draft.applicationDeadline?.toISOString() ?? null, submissionDeadline: draft.submissionDeadline?.toISOString() ?? null }}
          feePercent={feeBps() / 100}
          scripts={scripts.map((s) => s.title)}
          readOnly={!canEdit(ctx)}
          moneyRole={ctx.permissions === "owner" || ctx.permissions === "admin"}
          paymentsLabel={mode === "stripe" ? "Payments by Stripe" : mode === "simulated" ? "Test mode: payments are simulated" : "Payments not connected"}
        />
        <CastingPanel campaignId={c.id} recommendations={recommendations} shortlist={shortlist} readOnly={!canEdit(ctx)} />
        <VideosPanel
          campaignId={c.id}
          scripts={scripts}
          presenters={presenters}
          initial={videoJobs.map(toVideo)}
          readOnly={!canEdit(ctx)}
          providerLabel={videoProviderLabel()}
          centsPerSecond={centsPerSecond}
          videosLeft={usage.videosLeft}
          finals={finalsAvailable()}
          voices={getVoiceEngine() ? availablePresets().map((p) => ({ key: p.key, label: p.label, summary: p.summary, sampleUrl: p.sampleUrl })) : []}
        />
      </div>
    </div>
  );
}
