import { notFound } from "next/navigation";
import { requireCtx, canEdit } from "@/lib/auth";
import { db } from "@/lib/db";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { normalizeInput } from "@/lib/campaign-schema";
import { MODEL_STYLE_KEYS, jsonStrings, recommendModels, styleLabel } from "@/lib/models";
import { getUsage } from "@/lib/plans";
import { finalsAvailable, getVideoProvider, videoProviderLabel } from "@/lib/video/provider";
import { reapStaleVideoJobs } from "@/lib/video/pipeline";
import { toVideo } from "@/lib/video/view";
import { findTemplate } from "@/lib/video/templates";
import { imageList } from "@/lib/uploads";
import { getVoiceEngine } from "@/lib/voice/elevenlabs";
import { availablePresets } from "@/lib/voice/presets";
import { Studio, type StudioModel, type StudioPick } from "@/components/studio/Studio";

export const metadata = { title: "Studio" };

/** Studio: campaign basics → influencer → product photos → template + prompt → videos. */
export default async function StudioPage({ params, searchParams }: PageProps<"/campaigns/[id]/studio">) {
  const ctx = await requireCtx();
  const { id } = await params;
  const sp = await searchParams;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) notFound();
  const input = normalizeInput(c.input);
  await reapStaleVideoJobs(c.id);

  const [secs, roster, shortlistRows, videoJobs, usage] = await Promise.all([
    currentSections(c.id),
    db.ugcModel.findMany({
      where: { status: "active", OR: [{ isCore: true }, { ownerOrgId: ctx.org.id }], NOT: { origin: "real_person", consentRef: null } },
      orderBy: [{ isCore: "desc" }, { coreRank: "asc" }, { name: "asc" }],
      include: { styles: { where: { status: "ready", previewUrl: { not: null } } } },
    }),
    db.campaignModel.findMany({ where: { campaignId: c.id, status: { in: ["proposed", "booked"] } }, orderBy: { createdAt: "asc" } }),
    db.aIJob.findMany({ where: { campaignId: c.id, jobType: "video" }, orderBy: { createdAt: "desc" }, take: 40 }),
    getUsage(ctx.org.id),
  ]);

  const usable = roster.filter((m) => m.styles.length > 0);
  // "Good fit" badges: deterministic scoring against what the brand has entered so far.
  const ranked = input.product.name.trim()
    ? recommendModels(
        usable.map((m) => ({ ...m, languages: jsonStrings(m.languages), niches: jsonStrings(m.niches), platforms: jsonStrings(m.platforms), tone: jsonStrings(m.tone) })),
        input,
        { limit: 12 },
      ).filter((r) => r.score >= 3)
    : [];
  const reasons = new Map(ranked.map((r) => [r.model.id, r.reasons]));
  const order = new Map(ranked.map((r, i) => [r.model.id, i]));

  const models: StudioModel[] = usable
    .map((m) => ({
      id: m.id,
      name: m.name,
      ageRange: m.ageRange,
      bio: m.bio.slice(0, 200),
      niches: jsonStrings(m.niches).filter((n) => n.length <= 32),
      styles: [...m.styles]
        .sort((a, b) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never))
        .map((s) => ({ style: s.style, label: styleLabel(s.style), previewUrl: s.previewUrl! })),
      reasons: reasons.get(m.id) ?? [],
    }))
    .sort((a, b) => (order.get(a.id) ?? 1000) - (order.get(b.id) ?? 1000)); // stable: roster order for the rest

  const ids = new Set(models.map((m) => m.id));
  const shortlist: StudioPick[] = shortlistRows.filter((r) => ids.has(r.modelId)).map((r) => ({ modelId: r.modelId, style: r.style }));

  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const template = one(sp.template);
  const stepParam = Number(one(sp.step));
  const firstOpen = !input.product.name.trim() || !input.product.description.trim() ? 1 : shortlist.length === 0 ? 2 : imageList(input.product.images).length === 0 && !findTemplate(template) ? 3 : 4;
  const step = stepParam >= 1 && stepParam <= 4 ? stepParam : firstOpen;

  let centsPerSecond = 0;
  try {
    centsPerSecond = getVideoProvider().centsPerSecond;
  } catch {}

  return (
    <Studio
      campaignId={c.id}
      initialInput={input}
      initialStep={step}
      initialTemplate={template}
      roster={models}
      initialShortlist={shortlist}
      initialVideos={videoJobs.map(toVideo)}
      voices={getVoiceEngine() ? availablePresets().map((p) => ({ key: p.key, label: p.label, summary: p.summary, sampleUrl: p.sampleUrl })) : []}
      readOnly={!canEdit(ctx)}
      providerLabel={videoProviderLabel()}
      centsPerSecond={centsPerSecond}
      videosLeft={usage.videosLeft}
      finals={finalsAvailable()}
      hasPackage={Object.keys(secs).length > 0}
    />
  );
}
