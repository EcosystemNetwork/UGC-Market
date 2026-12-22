import "server-only";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { finishGeneration } from "../generations";
import { audit } from "../audit";
import { normalizeInput, SCRIPT_DERIVED, SECTION_META, SECTION_SCHEMAS, type CampaignInput, type SectionKey } from "../campaign-schema";
import { currentSections, saveSection } from "../sections";
import { currentScript, type ScriptChoice } from "../selections";
import { getProvider, ProviderError, type TokenUsage } from "./provider";
import { SYSTEM_BASE, describeInput, type BrandContext } from "./prompts";
import { mockAnalysis, mockAudience, mockExpand, mockSection, mockSimplify, type Analysis, type Audience } from "./mock";

const AnalysisSchema = z.object({
  productSummary: z.string(),
  keyBenefits: z.array(z.string()),
  proofPoints: z.array(z.string()),
  claimRisks: z.array(z.string()),
  categoryInsight: z.string(),
});
const AudienceSchema = z.object({
  primaryPersona: z.string(),
  segments: z.array(z.string()),
  painPoints: z.array(z.string()),
  motivations: z.array(z.string()),
  objections: z.array(z.string()),
  languageCues: z.array(z.string()),
});

export async function loadContext(campaignId: string) {
  const campaign = await db.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    include: { organization: { include: { brandProfile: true } } },
  });
  const o = campaign.organization;
  const bp = o.brandProfile;
  const brand: BrandContext = {
    name: o.name,
    website: o.website,
    industry: o.industry,
    description: bp?.description,
    audience: bp?.audience,
    platforms: Array.isArray(bp?.platforms) ? (bp.platforms as string[]) : [],
    location: bp?.location,
    guidelines: o.brandGuidelines,
  };
  return { campaign, brand, input: normalizeInput(campaign.input) };
}

const STAGE_TASKS: Record<SectionKey, string> = {
  strategy:
    "Write the campaign strategy: overview, objectives, target audience, customer pain points, one core marketing message, USPs, suggested content strategy, platform recommendations (one per chosen platform, with format tips) and 3 recommended creator profiles (judged on content capability, not follower count).",
  concepts:
    "Write exactly 5 distinct video concepts. Each must differ in format and emotional angle. Every hook must be specific to this product and audience and land in under 2 seconds.",
  scripts:
    "Write 3 scripts, each based on a different concept above. Each has 4–6 scenes with dialogue, voiceover, on-screen text, visual instructions and product placement. Where a creator must speak about results, write a bracketed placeholder like [your honest experience] instead of inventing one. Also give 5 alternative opening hooks.",
  shotList:
    "Write the filming checklist: opening shot, product close-up, product demonstration, lifestyle footage, reaction shot, supporting footage and final CTA shot (more if useful), with framing and notes, plus phone-filming equipment tips.",
  deliverables:
    "Define deliverable specifications for the requested deliverables: quantity, duration, aspect ratio, resolution, file format; captions, raw footage, revisions and submission method; and usage rights. Usage rights must license, not transfer, ownership of creator footage, and paid-ad use must be opt-in.",
  quality:
    "Review the campaign materials above as a strict compliance and quality checker. Score each of: Clarity, Creative differentiation, Audience relevance, Hook strength, Product integration, CTA clarity, Brief completeness, Production feasibility, from 1–10, each with a concrete explanation (not a prediction of campaign success). Flag every compliance issue (unsupported claims, fabricated-sounding testimony, missing disclosure, music rights) with its location and fix. List required disclosures.",
  brief:
    "Compile the creator brief from everything above: campaign description, brand background, product information, objectives, creator expectations, content requirements, mandatory talking points, prohibited claims (include every claim risk and compliance flag), required disclosures and submission instructions, and a dated timeline using the campaign deadlines.",
  marketing:
    "Write the campaign's recruitment materials: campaign title, a thumbnail concept (describe the image), marketplace description, creator recruitment post, social media announcement, email invitation (subject + body, with {first_name} placeholder), and a 5–7 question creator FAQ. State compensation transparently.",
  admin:
    "Write the campaign administration pack: phased timeline with owners, creator checklist, submission checklist, approval criteria, revision criteria and campaign completion checklist (including recording usage-rights terms).",
};

type Stage =
  | { id: string; label: string; kind: "analysis" }
  | { id: string; label: string; kind: "audience" }
  | { id: string; label: string; kind: "section"; key: SectionKey };

/** The nine stages from the PRD; stage 9 compiles the brief, recruitment kit and admin pack. */
const STAGES: Stage[] = [
  { id: "analyze", label: "Analyzing the brief", kind: "analysis" },
  { id: "audience", label: "Building the audience strategy", kind: "audience" },
  { id: "strategy", label: "Writing the campaign strategy", kind: "section", key: "strategy" },
  { id: "concepts", label: "Generating video concepts", kind: "section", key: "concepts" },
  { id: "scripts", label: "Writing scripts", kind: "section", key: "scripts" },
  { id: "shotList", label: "Building the shot list", kind: "section", key: "shotList" },
  { id: "deliverables", label: "Specifying deliverables", kind: "section", key: "deliverables" },
  { id: "quality", label: "Compliance and quality check", kind: "section", key: "quality" },
  { id: "brief", label: "Compiling the creator brief", kind: "section", key: "brief" },
  { id: "marketing", label: "Compiling the recruitment kit", kind: "section", key: "marketing" },
  { id: "admin", label: "Compiling campaign administration", kind: "section", key: "admin" },
];

export const STAGE_LABELS: Record<string, string> = { ...Object.fromEntries(STAGES.map((s) => [s.id, s.label])), done: "Complete" };

function contextBlock(parts: Record<string, unknown>) {
  const entries = Object.entries(parts).filter(([, v]) => v !== undefined);
  if (!entries.length) return "";
  return "\n\n## Work produced so far (keep consistent with it)\n" + entries.map(([k, v]) => `### ${k}\n${JSON.stringify(v)}`).join("\n\n");
}

/**
 * Context for a section written around the selected script: that script and its concept stand in
 * for the full lists, so the section can't mix in the scripts the brand didn't pick.
 */
function scriptContext(key: SectionKey, parts: Record<string, unknown>, concepts: unknown, choice: ScriptChoice | null) {
  if (!choice || !SCRIPT_DERIVED.includes(key)) return contextBlock(parts);
  const others = Object.fromEntries(Object.entries(parts).filter(([k]) => k !== SECTION_META.concepts.title && k !== SECTION_META.scripts.title));
  const concept = (concepts as { concepts?: { title: string }[] } | undefined)?.concepts?.find((c) => c.title === choice.script.basedOnConcept);
  return `${contextBlock(others)}\n\n## Selected script (build around this)\nThe brand chose to produce this script. Write this section for it alone.\n${JSON.stringify({ script: choice.script, concept })}`;
}

const builtFrom = (key: SectionKey, choice: ScriptChoice | null) => (choice && SCRIPT_DERIVED.includes(key) ? { script: choice.fingerprint } : null);

/** Adds up a job's token usage; `columns()` is spread into the job update that ends it. */
function usageMeter() {
  const total: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    add: (u: TokenUsage) => {
      for (const k of Object.keys(total) as (keyof TokenUsage)[]) total[k] += u[k];
    },
    columns: () => ({ inputTokens: total.input, outputTokens: total.output, cacheReadTokens: total.cacheRead, cacheWriteTokens: total.cacheWrite }),
  };
}

/** Jobs left "running" by a server restart would block the campaign forever; fail them. */
export async function reapStaleJobs(campaignId: string) {
  const cutoff = new Date(Date.now() - getProvider().staleAfterMinutes * 60 * 1000);
  await db.aIJob.updateMany({
    where: { campaignId, jobType: { not: "video" }, status: { in: ["queued", "running"] }, createdAt: { lt: cutoff } },
    data: { status: "failed", errorMessage: "The job was interrupted (server restart or timeout). Retry it.", finishedAt: new Date() },
  });
}

async function updateJob(jobId: string, data: Prisma.AIJobUpdateInput) {
  await db.aIJob.update({ where: { id: jobId }, data });
}

/** Run the full generation pipeline for a job. Never throws; records failures on the job. */
export async function runGeneration(jobId: string) {
  const job = await db.aIJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "queued") return;
  const provider = getProvider();
  const usage = usageMeter();
  await updateJob(jobId, { status: "running", provider: provider.id, progress: 2 });

  try {
    const { campaign, brand, input } = await loadContext(job.campaignId);
    const existing = await currentSections(campaign.id);
    const inputText = describeInput(input, brand);
    const produced: Record<string, unknown> = {};
    let analysis: Analysis | undefined;
    let audience: Audience | undefined;
    const done: string[] = [];
    let choice = await currentScript(campaign.id, existing);
    const concepts = () => produced[SECTION_META.concepts.title] ?? existing.concepts?.content;

    // Approved sections are kept as-is and fed forward as context.
    for (const [k, s] of Object.entries(existing)) if (s?.approved) produced[SECTION_META[k as SectionKey].title] = s.content;

    for (let i = 0; i < STAGES.length; i++) {
      const stage = STAGES[i];
      await updateJob(jobId, { stage: stage.id, progress: Math.round((i / STAGES.length) * 100), ...usage.columns() });

      if (stage.kind === "analysis") {
        analysis = await provider.structured({
          stage: stage.id,
          schema: AnalysisSchema,
          system: SYSTEM_BASE,
          prompt: `${inputText}\n\n## Task\nAnalyze this brief. Summarize the product, list key benefits, the proof points a creator can show on camera, claim risks (anything that would need substantiation or contradicts stated limitations), and one category insight about what works in UGC for this category.`,
          mock: () => mockAnalysis(input, brand),
          effort: "low",
          onUsage: usage.add,
        });
        continue;
      }
      if (stage.kind === "audience") {
        audience = await provider.structured({
          stage: stage.id,
          schema: AudienceSchema,
          system: SYSTEM_BASE,
          prompt: `${inputText}${contextBlock({ "Brief analysis": analysis })}\n\n## Task\nBuild the audience strategy: primary persona, segments, pain points, motivations, purchase objections and language cues creators should use.`,
          mock: () => mockAudience(input, brand),
          effort: "low",
          onUsage: usage.add,
        });
        continue;
      }

      const key = stage.key;
      if (existing[key]?.approved) {
        done.push(key);
        continue;
      }
      const content = await provider.structured({
        stage: stage.id,
        schema: SECTION_SCHEMAS[key] as z.ZodType<unknown>,
        system: SYSTEM_BASE,
        prompt: `${inputText}${scriptContext(key, { "Brief analysis": analysis, "Audience strategy": audience, ...produced }, concepts(), choice)}\n\n## Task\n${STAGE_TASKS[key]}`,
        mock: () => mockSection(key, input, brand, { script: choice?.script }),
        onUsage: usage.add,
      });
      await saveSection(campaign.id, key, content, "ai", null, { generatedFrom: builtFrom(key, choice) });
      if (key === "scripts") {
        // The pick referred to the scripts just replaced; start again from the first new one.
        await db.campaignSelection.deleteMany({ where: { campaignId: campaign.id, sectionKey: "scripts" } });
        choice = await currentScript(campaign.id, await currentSections(campaign.id));
      }
      produced[SECTION_META[key].title] = content;
      done.push(key);
    }

    await db.campaign.update({ where: { id: campaign.id }, data: { status: campaign.status === "draft" ? "generated" : campaign.status } });
    await updateJob(jobId, {
      status: "succeeded",
      progress: 100,
      stage: "done",
      finishedAt: new Date(),
      ...usage.columns(),
      outputData: { sections: done, analysis, audience } as Prisma.InputJsonValue,
    });
    await audit(job.organizationId, null, "campaign.generated", "campaign", campaign.id);
  } catch (e) {
    const message = e instanceof ProviderError ? e.message : e instanceof Error ? `Generation failed: ${e.message}` : "Generation failed.";
    console.error("[generation]", jobId, e);
    // Sections saved before the failure stay in place; nothing already generated is lost.
    await updateJob(jobId, { status: "failed", errorMessage: message, finishedAt: new Date(), ...usage.columns() });
    // Failed generations don't count against the monthly allowance; give back a purchased credit too.
    if ((job.inputData as { usedCredit?: boolean })?.usedCredit) {
      await db.subscription.update({ where: { organizationId: job.organizationId }, data: { credits: { increment: 1 } } });
    }
  }
  await finishGeneration(jobId);
}

/* ------------------------------------------------------------------ */
/* Section-level AI actions                                            */
/* ------------------------------------------------------------------ */

export const SECTION_OPS = ["regenerate", "alternative", "expand", "simplify", "tone", "translate"] as const;
export type SectionOp = (typeof SECTION_OPS)[number];

function opInstruction(op: SectionOp, arg?: string) {
  switch (op) {
    case "regenerate":
      return "Rewrite this section from scratch with fresh thinking. Keep it consistent with the approved sections.";
    case "alternative":
      return "Produce a genuinely different alternative for this section: different angles, hooks and formats, same structure and requirements.";
    case "expand":
      return "Expand this section: add depth, specifics and production detail. Keep every existing item; you may add items.";
    case "simplify":
      return "Simplify this section: shorter sentences, plainer words, remove anything non-essential. Keep the structure.";
    case "tone":
      return `Rewrite this section in a ${arg || "more casual"} tone. Keep facts, requirements and structure identical.`;
    case "translate":
      return `Translate every text value in this section into ${arg || "Spanish"}. Keep JSON keys, structure, brand and product names unchanged. Keep disclosure hashtags recognizable on the target platform.`;
  }
}

export async function runSectionOp(jobId: string, userId: string) {
  const job = await db.aIJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "queued") return;
  const provider = getProvider();
  const usage = usageMeter();
  await updateJob(jobId, { status: "running", provider: provider.id, progress: 10 });
  const { key, op, arg, seed } = job.inputData as { key: SectionKey; op: SectionOp; arg?: string; seed?: number };
  try {
    const { campaign, brand, input } = await loadContext(job.campaignId);
    const sections = await currentSections(campaign.id);
    const current = sections[key];
    const approvedOthers: Record<string, unknown> = {};
    for (const [k, s] of Object.entries(sections)) if (k !== key && s?.approved) approvedOthers[SECTION_META[k as SectionKey].title] = s.content;
    // Approved sections are the user's locked decisions; without any, the strategy keeps things on-message.
    const otherContext = Object.keys(approvedOthers).length
      ? approvedOthers
      : key !== "strategy" && sections.strategy
        ? { Strategy: sections.strategy.content }
        : {};

    // Rewriting from scratch uses the selected script; edits to the current text keep what it was built from.
    const rewrite = op === "regenerate" || op === "alternative";
    const choice = rewrite && SCRIPT_DERIVED.includes(key) ? await currentScript(campaign.id, sections) : null;

    const mock = (): unknown => {
      if (rewrite) return mockSection(key, input, brand, { seed: seed ?? 1, script: choice?.script });
      if (!current) return mockSection(key, input, brand);
      if (op === "simplify") return mockSimplify(current.content);
      if (op === "expand") return mockExpand(current.content);
      throw new ProviderError(`"${op === "tone" ? "Change tone" : "Translate"}" needs an AI model. Set AI_PROVIDER in .env (see .env.example), then restart the server.`);
    };

    const content = await provider.structured({
      stage: `${key}:${op}`,
      schema: SECTION_SCHEMAS[key] as z.ZodType<unknown>,
      system: SYSTEM_BASE,
      prompt: `${describeInput(input, brand)}${scriptContext(key, otherContext, sections.concepts?.content, choice)}\n\n## Current "${SECTION_META[key].title}" section\n${JSON.stringify(current?.content ?? null)}\n\n## Task\n${opInstruction(op, arg)}\nTask for this section in general: ${STAGE_TASKS[key]}`,
      mock,
      onUsage: usage.add,
    });
    await saveSection(campaign.id, key, content, op, userId, rewrite ? { generatedFrom: builtFrom(key, choice) } : {});
    await updateJob(jobId, { status: "succeeded", progress: 100, stage: "done", finishedAt: new Date(), ...usage.columns() });
    await audit(job.organizationId, userId, `section.${op}`, "campaign", campaign.id);
  } catch (e) {
    const message = e instanceof ProviderError ? e.message : e instanceof Error ? e.message : "Action failed.";
    console.error("[section-op]", jobId, e);
    await updateJob(jobId, { status: "failed", errorMessage: message, finishedAt: new Date(), ...usage.columns() });
  }
  await finishGeneration(jobId);
}

/* ------------------------------------------------------------------ */
/* Rebuild from the selected script                                    */
/* ------------------------------------------------------------------ */

/** Rewrite the given script-derived sections around the selected script. Finished ones are kept if a later one fails. */
export async function runRebuild(jobId: string, userId: string) {
  const job = await db.aIJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "queued") return;
  const provider = getProvider();
  const usage = usageMeter();
  await updateJob(jobId, { status: "running", provider: provider.id, progress: 5 });
  const requested = (job.inputData as { keys: SectionKey[] }).keys;
  const keys = SCRIPT_DERIVED.filter((k) => requested.includes(k));
  try {
    const { campaign, brand, input } = await loadContext(job.campaignId);
    const sections = await currentSections(campaign.id);
    const choice = await currentScript(campaign.id, sections);
    if (!choice) throw new Error("There's no script to build from yet.");

    const context: Record<string, unknown> = { [SECTION_META.strategy.title]: sections.strategy?.content };
    // Sections that aren't being rebuilt stay as they are, so the new ones have to agree with them.
    for (const k of SCRIPT_DERIVED) if (!keys.includes(k) && sections[k]?.generatedFrom?.script === choice.fingerprint) context[SECTION_META[k].title] = sections[k]!.content;
    const quality = sections.quality?.content as { complianceFlags?: unknown; requiredDisclosures?: unknown } | undefined;
    if (quality) context["Compliance review"] = { complianceFlags: quality.complianceFlags, requiredDisclosures: quality.requiredDisclosures };

    for (const [i, key] of keys.entries()) {
      await updateJob(jobId, { stage: key, progress: Math.max(5, Math.round((i / keys.length) * 100)), ...usage.columns() });
      const content = await provider.structured({
        stage: `${key}:rebuild`,
        schema: SECTION_SCHEMAS[key] as z.ZodType<unknown>,
        system: SYSTEM_BASE,
        prompt: `${describeInput(input, brand)}${scriptContext(key, context, sections.concepts?.content, choice)}\n\n## Task\n${STAGE_TASKS[key]}`,
        mock: () => mockSection(key, input, brand, { script: choice.script }),
        onUsage: usage.add,
      });
      await saveSection(campaign.id, key, content, "rebuild", userId, { generatedFrom: builtFrom(key, choice) });
      context[SECTION_META[key].title] = content;
    }
    await updateJob(jobId, {
      status: "succeeded",
      progress: 100,
      stage: "done",
      finishedAt: new Date(),
      ...usage.columns(),
      outputData: { sections: keys, script: choice.script.title } as Prisma.InputJsonValue,
    });
    await audit(job.organizationId, userId, "campaign.rebuilt_from_script", "campaign", campaign.id);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Rebuild failed.";
    console.error("[rebuild]", jobId, e);
    await updateJob(jobId, { status: "failed", errorMessage: message, finishedAt: new Date(), ...usage.columns() });
  }
  await finishGeneration(jobId);
}

/** Job types that write campaign sections. One at a time per campaign. */
export const SECTION_JOB_TYPES = ["generate", "section", "rebuild"];

export type { CampaignInput };
