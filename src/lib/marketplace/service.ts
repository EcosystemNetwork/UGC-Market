import "server-only";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { normalizeInput, PLATFORMS } from "@/lib/campaign-schema";
import { jsonStrings, MODEL_STYLE_KEYS, recommendModels } from "@/lib/models";
import { runVideoRender, type VideoInput } from "@/lib/video/pipeline";
import { currentSections } from "@/lib/sections";
import { feeBps, feeFor, MAX_PRICE_CENTS, MAX_REVISIONS, MAX_SLOTS, MIN_PRICE_CENTS, OPEN_TO, parseUsd, usd, type OpenTo } from "./fees";
import * as stripe from "./stripe";
import { notifyAdmins, notifyCreator, notifyOrg } from "@/lib/notify";
import { parseDeliveryRef } from "./deliveries";
import { reviewDays } from "./fees";

/**
 * Marketplace operations shared by the app's route handlers, the agent REST API and MCP.
 * Each returns { ok: true, ... } or { ok: false, error, status }. State changes use conditional
 * updates (updateMany with the expected current state), so double clicks and webhook retries are no-ops.
 */

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number };
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });

/** Who is acting on the brand side: a signed-in member, or an agent using an API key. */
export type Actor = { orgId: string; userId: string | null; via: "app" | "api" };

const AI_AUTO_APPLY = 6;
const brandLink = (campaignId: string) => `/campaigns/${campaignId}#brief`;
const CREATOR_LINK = "/creator";

/* ------------------------------------------------------------------ */
/* Briefs                                                              */
/* ------------------------------------------------------------------ */

export type BriefFields = {
  title?: unknown;
  summary?: unknown;
  deliverables?: unknown;
  platforms?: unknown;
  niches?: unknown;
  price?: unknown; // dollars
  slots?: unknown;
  openTo?: unknown;
  applicationDeadline?: unknown;
  submissionDeadline?: unknown;
};

const strList = (v: unknown, max = 10) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n,]/) : [])
    .filter((x): x is string => typeof x === "string")
    .map((s) => s.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, max);

function toDate(v: unknown): Date | null | "invalid" {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") return "invalid";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : v);
  return isNaN(d.getTime()) ? "invalid" : d;
}

/** Suggested brief for a campaign, from its wizard answers. Price = budget split over the creator count. */
export function briefDefaults(c: { name: string; input: unknown; budget: number | null; creatorCount: number | null; applicationDeadline: Date | null; submissionDeadline: Date | null }) {
  const input = normalizeInput(c.input);
  const slots = Math.min(Math.max(c.creatorCount ?? 1, 1), MAX_SLOTS);
  const per = c.budget ? Math.round((c.budget * 100) / slots) : 25_000;
  return {
    title: c.name,
    summary: [input.product.description, input.audience.demographics && `Audience: ${input.audience.demographics}`].filter(Boolean).join("\n\n"),
    deliverables: input.config.deliverables,
    platforms: input.config.platforms,
    niches: [input.product.category].filter(Boolean),
    priceCents: Math.min(Math.max(per, MIN_PRICE_CENTS), MAX_PRICE_CENTS),
    slots,
    openTo: "all" as OpenTo,
    applicationDeadline: c.applicationDeadline,
    submissionDeadline: c.submissionDeadline,
  };
}

function parseBriefFields(f: BriefFields) {
  const out: Record<string, unknown> = {};
  if (f.title !== undefined) {
    const t = String(f.title).trim().slice(0, 120);
    if (!t) return fail("Give the brief a title.");
    out.title = t;
  }
  if (f.summary !== undefined) out.summary = String(f.summary).trim().slice(0, 4000);
  if (f.deliverables !== undefined) out.deliverables = strList(f.deliverables);
  if (f.platforms !== undefined) out.platforms = strList(f.platforms).filter((p) => (PLATFORMS as readonly string[]).includes(p));
  if (f.niches !== undefined) out.niches = strList(f.niches, 8);
  if (f.price !== undefined) {
    const cents = parseUsd(f.price);
    if (cents === null || cents < MIN_PRICE_CENTS || cents > MAX_PRICE_CENTS) return fail(`Set a price per creator between $${MIN_PRICE_CENTS / 100} and $${MAX_PRICE_CENTS / 100}.`);
    out.priceCents = cents;
  }
  if (f.slots !== undefined) {
    const n = Number(f.slots);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SLOTS) return fail(`Hire between 1 and ${MAX_SLOTS} creators.`);
    out.slots = n;
  }
  if (f.openTo !== undefined) {
    if (!(OPEN_TO as readonly string[]).includes(String(f.openTo))) return fail("openTo must be all, human or ai.");
    out.openTo = String(f.openTo);
  }
  for (const k of ["applicationDeadline", "submissionDeadline"] as const) {
    if (f[k] === undefined) continue;
    const d = toDate(f[k]);
    if (d === "invalid") return fail(`${k} must be a date like 2027-02-01.`);
    out[k] = d;
  }
  return { ok: true as const, data: out };
}

async function briefForOrg(orgId: string, briefId: string) {
  return db.brief.findFirst({ where: { id: briefId, organizationId: orgId } });
}

/** Create or update the campaign's brief. Price is locked once anyone has been accepted. */
export async function saveBrief(actor: Actor, campaignId: string, fields: BriefFields): Promise<Result<{ briefId: string }>> {
  const c = await db.campaign.findFirst({ where: { id: campaignId, organizationId: actor.orgId }, include: { brief: true } });
  if (!c) return fail("Campaign not found", 404);
  const existing = c.brief;
  if (existing && (existing.status === "closed" || existing.status === "cancelled")) return fail("This brief is closed. Reopen it to make changes.", 409);
  const parsed = parseBriefFields(fields);
  if (!parsed.ok) return parsed;
  const data = parsed.data;

  if (existing) {
    if (data.priceCents !== undefined && data.priceCents !== existing.priceCents) {
      const hired = await db.application.count({ where: { briefId: existing.id, status: "accepted" } });
      if (hired) return fail("The price can't change after you've accepted a creator.", 409);
    }
    if (typeof data.slots === "number") {
      const hired = await db.application.count({ where: { briefId: existing.id, status: "accepted" } });
      if (data.slots < hired) return fail(`You've already accepted ${hired} creators; slots can't go below that.`, 409);
    }
    await db.brief.update({ where: { id: existing.id }, data: data as Prisma.BriefUpdateInput });
    await audit(actor.orgId, actor.userId, "brief.updated", "brief", existing.id);
    return { ok: true, briefId: existing.id };
  }

  const d = briefDefaults(c);
  const brief = await db.brief.create({
    data: {
      campaignId: c.id,
      organizationId: actor.orgId,
      feeBps: feeBps(),
      createdVia: actor.via,
      ...d,
      ...(data as object),
    } as Prisma.BriefUncheckedCreateInput,
  });
  await audit(actor.orgId, actor.userId, "brief.created", "brief", brief.id);
  return { ok: true, briefId: brief.id };
}

/**
 * Publish: draft/pending_approval → open. Agents can't publish; they leave the brief waiting for
 * a person to approve it in the app (the owner sees the price, slots and total before it goes live).
 */
export async function publishBrief(actor: Actor, briefId: string): Promise<Result<{ status: string }>> {
  const b = await briefForOrg(actor.orgId, briefId);
  if (!b) return fail("Brief not found", 404);
  if (actor.via === "api") {
    if (b.status !== "draft") return fail(`The brief is ${b.status}; only drafts can be submitted for approval.`, 409);
    await db.brief.update({ where: { id: b.id }, data: { status: "pending_approval" } });
    await audit(actor.orgId, null, "brief.approval_requested", "brief", b.id);
    return { ok: true, status: "pending_approval" };
  }
  if (!b.title || !b.summary) return fail("Add a title and a summary before publishing.");
  const { count } = await db.brief.updateMany({
    where: { id: b.id, status: { in: ["draft", "pending_approval", "closed"] } },
    data: { status: "open", publishedAt: b.publishedAt ?? new Date() },
  });
  if (!count) return fail("The brief is already open.", 409);
  await audit(actor.orgId, actor.userId, "brief.published", "brief", b.id);
  if (b.openTo !== "human") await autoApplyRoster(b.id);
  return { ok: true, status: "open" };
}

export async function closeBrief(actor: Actor, briefId: string): Promise<Result> {
  const b = await briefForOrg(actor.orgId, briefId);
  if (!b) return fail("Brief not found", 404);
  const { count } = await db.brief.updateMany({ where: { id: b.id, status: { in: ["open", "pending_approval", "draft"] } }, data: { status: "closed" } });
  if (!count) return fail("The brief isn't open.", 409);
  // Pending applicants are told no; hires already accepted continue.
  const pending = await db.application.findMany({ where: { briefId: b.id, status: "applied", kind: "human" }, select: { creatorId: true } });
  await db.application.updateMany({ where: { briefId: b.id, status: "applied" }, data: { status: "rejected" } });
  await audit(actor.orgId, actor.userId, "brief.closed", "brief", b.id);
  for (const a of pending) {
    await notifyCreator(a.creatorId, { kind: "application.closed", subject: `"${b.title}" has closed`, body: `The brand closed "${b.title}" without selecting your application. Thanks for applying.`, link: "/briefs" });
  }
  return { ok: true };
}

/** Best-fit roster models apply to an open brief on their own, each in its first ready style. */
export async function autoApplyRoster(briefId: string) {
  const b = await db.brief.findUniqueOrThrow({ where: { id: briefId }, include: { campaign: true } });
  const roster = await db.ugcModel.findMany({
    where: { status: "active", OR: [{ isCore: true }, { ownerOrgId: b.organizationId }], NOT: { origin: "real_person", consentRef: null } },
    include: { styles: { where: { status: "ready", previewUrl: { not: null } } } },
  });
  const input = normalizeInput(b.campaign.input);
  const ranked = recommendModels(
    roster
      .filter((m) => m.styles.length > 0)
      .map((m) => ({ ...m, languages: jsonStrings(m.languages), niches: jsonStrings(m.niches), platforms: jsonStrings(m.platforms), tone: jsonStrings(m.tone) })),
    input,
    { limit: AI_AUTO_APPLY },
  );
  // Models the brand already shortlisted for this campaign apply first, in the style they picked.
  const shortlisted = await db.campaignModel.findMany({ where: { campaignId: b.campaignId, status: { in: ["proposed", "booked"] } } });
  const picks = new Map<string, { style: string; pitch: string }>();
  for (const s of shortlisted) picks.set(s.modelId, { style: s.style, pitch: s.reason ?? "Shortlisted by your team" });
  for (const r of ranked) {
    if (picks.has(r.model.id)) continue;
    const style = [...r.model.styles].sort((a, c) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(c.style as never))[0]?.style;
    if (style) picks.set(r.model.id, { style, pitch: r.reasons.join(" · ") || "General fit for this brief" });
  }
  const fee = feeFor(b.priceCents, b.feeBps);
  for (const [modelId, p] of picks) {
    await db.application.upsert({
      where: { briefId_modelId_style: { briefId: b.id, modelId, style: p.style } },
      create: { briefId: b.id, kind: "ai", modelId, style: p.style, pitch: p.pitch.slice(0, 500), amountCents: b.priceCents, feeCents: fee },
      update: {},
    });
  }
}

/* ------------------------------------------------------------------ */
/* Creator side                                                        */
/* ------------------------------------------------------------------ */

export async function applyToBrief(creatorId: string, briefId: string, pitch: unknown): Promise<Result<{ applicationId: string }>> {
  const b = await db.brief.findUnique({ where: { id: briefId } });
  if (!b || b.status !== "open") return fail("This brief isn't taking applications.", 404);
  if (b.openTo === "ai") return fail("This brief is for AI roster models only.", 403);
  if (b.applicationDeadline && b.applicationDeadline.getTime() < Date.now() - 12 * 3600 * 1000) return fail("Applications for this brief have closed.", 409);
  const p = await db.creatorProfile.findUniqueOrThrow({ where: { id: creatorId } });
  if (!p.acceptingWork) return fail("Turn on 'Accepting work' in your profile to apply.", 409);
  const text = typeof pitch === "string" ? pitch.trim().slice(0, 1500) : "";
  if (text.length < 20) return fail("Tell the brand in a sentence or two why you're a fit (at least 20 characters).");
  const existing = await db.application.findUnique({ where: { briefId_creatorId: { briefId: b.id, creatorId } } });
  if (existing && existing.status !== "withdrawn") return fail("You've already applied to this brief.", 409);
  const data = { pitch: text, status: "applied", amountCents: b.priceCents, feeCents: feeFor(b.priceCents, b.feeBps) };
  const app = existing
    ? await db.application.update({ where: { id: existing.id }, data })
    : await db.application.create({ data: { briefId: b.id, kind: "human", creatorId, ...data } });
  await notifyOrg(b.organizationId, {
    kind: "application.new",
    subject: `New applicant for "${b.title}": ${p.displayName}`,
    body: `${p.displayName} applied to "${b.title}" at ${usd(b.priceCents)}.\n\n"${text}"`,
    link: brandLink(b.campaignId),
  });
  return { ok: true, applicationId: app.id };
}

export async function withdrawApplication(creatorId: string, applicationId: string): Promise<Result> {
  const { count } = await db.application.updateMany({ where: { id: applicationId, creatorId, status: "applied" }, data: { status: "withdrawn" } });
  return count ? { ok: true } : fail("Only pending applications can be withdrawn.", 409);
}

/** Deliver a video for a paid hire. Uploads aren't wired yet, so creators share a link. */
export async function submitVideo(creatorId: string, applicationId: string, videoUrl: unknown, note: unknown): Promise<Result> {
  const url = typeof videoUrl === "string" ? videoUrl.trim() : "";
  const uploaded = parseDeliveryRef(url);
  if (uploaded ? uploaded.applicationId !== applicationId : !/^https:\/\/\S+$/.test(url) || url.length > 500) {
    return fail("Upload the video, or share it as an https:// link (Drive, Dropbox, Frame.io…).");
  }
  const app = await db.application.findFirst({ where: { id: applicationId, creatorId, status: "accepted" }, include: { brief: true, creator: true } });
  if (!app) return fail("Hire not found", 404);
  const { count } = await db.application.updateMany({
    where: { id: app.id, hireStatus: { in: ["funded", "revision_requested"] } },
    data: { hireStatus: "submitted" },
  });
  if (!count) return fail(app.hireStatus === "awaiting_funding" ? "Wait until the brand has paid into escrow before delivering." : "This hire isn't waiting for a video.", 409);
  await db.submission.create({ data: { applicationId: app.id, videoUrl: url, note: typeof note === "string" ? note.trim().slice(0, 1000) : "" } });
  await notifyOrg(app.brief.organizationId, {
    kind: "submission.new",
    subject: `${app.creator?.displayName ?? "A creator"} delivered a video for "${app.brief.title}"`,
    body: `Review it within ${reviewDays()} days: approve it to release ${usd(app.amountCents)}, or ask for a revision. If you don't respond, it's approved automatically.`,
    link: brandLink(app.brief.campaignId),
  });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Brand side: hiring, escrow, review, release                         */
/* ------------------------------------------------------------------ */

async function appForOrg(orgId: string, applicationId: string) {
  return db.application.findFirst({
    where: { id: applicationId, brief: { organizationId: orgId } },
    include: { brief: true, creator: true, model: true },
  });
}

export async function decideApplication(actor: Actor, applicationId: string, decision: "accept" | "reject"): Promise<Result<{ hireStatus?: string }>> {
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app) return fail("Application not found", 404);
  if (decision === "reject") {
    const { count } = await db.application.updateMany({ where: { id: app.id, status: "applied" }, data: { status: "rejected" } });
    if (!count) return fail("Only pending applications can be rejected.", 409);
    await audit(actor.orgId, actor.userId, "application.rejected", "application", app.id);
    await notifyCreator(app.creatorId, { kind: "application.rejected", subject: `Update on "${app.brief.title}"`, body: `The brand went with other creators for "${app.brief.title}". Thanks for applying.`, link: "/briefs" });
    return { ok: true };
  }
  if (app.brief.status !== "open") return fail("Open the brief before hiring.", 409);
  const hired = await db.application.count({ where: { briefId: app.briefId, status: "accepted" } });
  if (hired >= app.brief.slots) return fail(`All ${app.brief.slots} slots are filled. Add a slot to hire more.`, 409);
  const { count } = await db.application.updateMany({
    where: { id: app.id, status: "applied" },
    data: { status: "accepted", hireStatus: "awaiting_funding", acceptedAt: new Date() },
  });
  if (!count) return fail("Only pending applications can be accepted.", 409);
  await audit(actor.orgId, actor.userId, "application.accepted", "application", app.id);
  await notifyCreator(app.creatorId, {
    kind: "application.accepted",
    subject: `You're hired for "${app.brief.title}"`,
    body: `The brand accepted your application at ${usd(app.amountCents)}. Wait for their payment into escrow before you start; we'll tell you when it lands.`,
    link: CREATOR_LINK,
  });
  return { ok: true, hireStatus: "awaiting_funding" };
}

/**
 * Pay a hire into escrow. Agents can't move money: they get the app URL where the owner pays.
 * With Stripe, returns a Checkout URL; the webhook (or the return page) marks it funded.
 */
export async function fundHire(actor: Actor, applicationId: string, baseUrl: string): Promise<Result<{ checkoutUrl?: string; funded?: boolean }>> {
  if (actor.via === "api") return fail("Agents can't pay. Ask the account owner to pay for this hire in the app.", 403);
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app || app.status !== "accepted") return fail("Hire not found", 404);
  if (app.hireStatus !== "awaiting_funding") return fail("This hire is already paid.", 409);
  const mode = stripe.paymentsMode();
  if (mode === "off") return fail("Payments aren't connected yet.", 501);
  if (mode === "simulated") {
    await markFunded(app.id, null, true);
    await audit(actor.orgId, actor.userId, "hire.funded_simulated", "application", app.id);
    return { ok: true, funded: true };
  }
  const back = `${baseUrl}/campaigns/${app.brief.campaignId}#brief`;
  const s = await stripe.createHireCheckout({
    applicationId: app.id,
    briefTitle: app.brief.title,
    creatorName: app.creator?.displayName ?? app.model?.name ?? "creator",
    amountCents: app.amountCents,
    feeCents: app.feeCents,
    successUrl: `${back}?paid=${app.id}`,
    cancelUrl: back,
  });
  await db.application.update({ where: { id: app.id }, data: { checkoutRef: s.id } });
  return { ok: true, checkoutUrl: s.url };
}

/** Escrow received. Idempotent: only the first call for a hire records the charge. */
export async function markFunded(applicationId: string, chargeRef: string | null, simulated: boolean) {
  const app = await db.application.findUniqueOrThrow({ where: { id: applicationId }, include: { brief: true } });
  const { count } = await db.application.updateMany({
    where: { id: app.id, hireStatus: "awaiting_funding" },
    data: { hireStatus: "funded", fundedAt: new Date(), chargeRef },
  });
  if (!count) return false;
  await db.ledgerEntry.create({
    data: { organizationId: app.brief.organizationId, applicationId: app.id, kind: "charge", amountCents: app.amountCents + app.feeCents, ref: chargeRef, simulated },
  });
  await notifyCreator(app.creatorId, {
    kind: "hire.funded",
    subject: `Paid into escrow: start "${app.brief.title}"`,
    body: `${usd(app.amountCents)} for "${app.brief.title}" is in escrow. Make the video${app.brief.submissionDeadline ? ` by ${app.brief.submissionDeadline.toISOString().slice(0, 10)}` : ""} and deliver it from your dashboard.`,
    link: CREATOR_LINK,
  });
  return true;
}

/** After Stripe Checkout redirects back: confirm the payment without waiting for the webhook. */
export async function confirmCheckout(orgId: string, applicationId: string) {
  const app = await appForOrg(orgId, applicationId);
  if (!app?.checkoutRef || app.hireStatus !== "awaiting_funding" || stripe.paymentsMode() !== "stripe") return;
  const { paid, chargeId } = await stripe.chargeForCheckout(app.checkoutRef);
  if (paid) await markFunded(app.id, chargeId, false);
}

export async function reviewSubmission(
  actor: Actor,
  applicationId: string,
  decision: "approve" | "revision",
  feedback: unknown,
): Promise<Result<{ hireStatus: string }>> {
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app) return fail("Hire not found", 404);
  const latest = await db.submission.findFirst({ where: { applicationId: app.id }, orderBy: { createdAt: "desc" } });
  if (!latest || app.hireStatus !== "submitted") return fail("There's no submitted video to review.", 409);
  const text = typeof feedback === "string" ? feedback.trim().slice(0, 2000) : "";

  if (decision === "revision") {
    if (app.revisions >= MAX_REVISIONS) return fail(`This hire has used its ${MAX_REVISIONS} revisions. Approve it or open a dispute.`, 409);
    if (text.length < 10) return fail("Tell the creator what to change.");
    const { count } = await db.application.updateMany({
      where: { id: app.id, hireStatus: "submitted" },
      data: { hireStatus: "revision_requested", revisions: { increment: 1 } },
    });
    if (!count) return fail("This video was already reviewed.", 409);
    await db.submission.update({ where: { id: latest.id }, data: { decision: "revision", feedback: text, decidedAt: new Date() } });
    await audit(actor.orgId, actor.userId, "hire.revision_requested", "application", app.id);
    await notifyCreator(app.creatorId, { kind: "hire.revision", subject: `Revision requested for "${app.brief.title}"`, body: `The brand asked for changes:\n\n${text}`, link: CREATOR_LINK });
    return { ok: true, hireStatus: "revision_requested" };
  }

  // Approving releases money, so agents can only ask for it.
  if (actor.via === "api") {
    await db.application.update({ where: { id: app.id }, data: { releaseRequestedByAgent: true } });
    await audit(actor.orgId, null, "hire.release_requested", "application", app.id);
    return { ok: true, hireStatus: "submitted" };
  }
  const r = await approveHire(app.id, "brand", actor.userId, text);
  return r ? { ok: true, hireStatus: r } : fail("This video was already reviewed.", 409);
}

/**
 * Approve the latest submitted video and release payment. Used by the brand, by the review-window
 * sweep ("auto"), and by a platform admin resolving a dispute ("admin", from "disputed").
 * Returns the new hire status, or null if the hire wasn't in a state that allows it.
 */
export async function approveHire(applicationId: string, by: "brand" | "auto" | "admin", userId: string | null, feedback = ""): Promise<"approved" | "released" | null> {
  const app = await db.application.findUnique({ where: { id: applicationId }, include: { brief: true } });
  if (!app) return null;
  const from = by === "admin" ? "disputed" : "submitted";
  const { count } = await db.application.updateMany({
    where: { id: app.id, hireStatus: from },
    data: { hireStatus: "approved", approvedAt: new Date(), releaseRequestedByAgent: false },
  });
  if (!count) return null;
  const latest = await db.submission.findFirst({ where: { applicationId: app.id }, orderBy: { createdAt: "desc" } });
  if (latest && !latest.decision) {
    const note = by === "auto" ? `Approved automatically after ${reviewDays()} days without a review.` : feedback || null;
    await db.submission.update({ where: { id: latest.id }, data: { decision: "approved", feedback: note, decidedAt: new Date() } });
  }
  await audit(app.brief.organizationId, userId, by === "auto" ? "hire.auto_approved" : by === "admin" ? "hire.dispute_released" : "hire.approved", "application", app.id);
  const released = await releaseHire(app.id);
  if (by === "auto") {
    await notifyOrg(app.brief.organizationId, {
      kind: "hire.auto_approved",
      subject: `Video for "${app.brief.title}" approved automatically`,
      body: `A delivered video went ${reviewDays()} days without a review, so it was approved and the creator was paid ${usd(app.amountCents)}.`,
      link: brandLink(app.brief.campaignId),
    });
  }
  await notifyCreator(app.creatorId, released
    ? { kind: "hire.released", subject: `You've been paid for "${app.brief.title}"`, body: `Your video was approved and ${usd(app.amountCents)} is on its way to your bank.`, link: CREATOR_LINK }
    : { kind: "hire.approved", subject: `Video approved for "${app.brief.title}"`, body: `Your video was approved. Set up payouts on your dashboard to receive ${usd(app.amountCents)}.`, link: CREATOR_LINK });
  return released ? "released" : "approved";
}

/** When a submitted video's review window ends: the latest submission's time plus the review days. */
export function reviewDeadline(submittedAt: Date): Date {
  return new Date(submittedAt.getTime() + reviewDays() * 24 * 60 * 60 * 1000);
}

/**
 * Approve every submitted video whose review window has passed. Runs from the cron endpoint and
 * lazily when the brand or creator opens their pages. Disputed hires are never auto-approved.
 */
export async function sweepOverdueReviews(scope: { briefId?: string; creatorId?: string } = {}, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - reviewDays() * 24 * 60 * 60 * 1000);
  const due = await db.application.findMany({
    where: { hireStatus: "submitted", ...scope, submissions: { some: { decision: null, createdAt: { lte: cutoff } } } },
    select: { id: true },
  });
  let n = 0;
  for (const a of due) if (await approveHire(a.id, "auto", null)) n++;
  return n;
}

/** A platform admin settles a dispute: pay the creator, or refund the brand. */
export async function resolveDispute(adminUserId: string, applicationId: string, outcome: unknown, note: unknown): Promise<Result<{ hireStatus: string }>> {
  if (outcome !== "release" && outcome !== "refund") return fail("outcome must be release or refund.");
  const text = typeof note === "string" ? note.trim().slice(0, 2000) : "";
  if (text.length < 10) return fail("Write a short resolution note for both sides.");
  const app = await db.application.findUnique({ where: { id: applicationId }, include: { brief: true } });
  if (!app || app.hireStatus !== "disputed") return fail("This hire isn't in dispute.", 409);
  const resolution = { disputeResolution: outcome === "release" ? "released" : "refunded", disputeNote: text, disputeResolvedAt: new Date() };

  let hireStatus: string;
  if (outcome === "release") {
    const r = await approveHire(app.id, "admin", adminUserId, text);
    if (!r) return fail("This hire changed; reload and try again.", 409);
    hireStatus = r;
  } else {
    if (app.chargeRef) await stripe.refundCharge({ applicationId: app.id, chargeId: app.chargeRef });
    const { count } = await db.application.updateMany({ where: { id: app.id, hireStatus: "disputed" }, data: { hireStatus: "refunded" } });
    if (!count) return fail("This hire changed; reload and try again.", 409);
    await db.ledgerEntry.create({
      data: { organizationId: app.brief.organizationId, applicationId: app.id, kind: "refund", amountCents: app.amountCents + app.feeCents, ref: app.chargeRef, simulated: !app.chargeRef },
    });
    await audit(app.brief.organizationId, adminUserId, "hire.dispute_refunded", "application", app.id);
    hireStatus = "refunded";
  }
  await db.application.update({ where: { id: app.id }, data: resolution });
  const verdict = outcome === "release" ? `the creator is paid ${usd(app.amountCents)}` : `the brand is refunded ${usd(app.amountCents + app.feeCents)}`;
  const body = `The UGC Market team resolved the dispute on "${app.brief.title}": ${verdict}.\n\n${text}`;
  await notifyOrg(app.brief.organizationId, { kind: "dispute.resolved", subject: `Dispute resolved: "${app.brief.title}"`, body, link: brandLink(app.brief.campaignId) });
  await notifyCreator(app.creatorId, { kind: "dispute.resolved", subject: `Dispute resolved: "${app.brief.title}"`, body, link: CREATOR_LINK });
  return { ok: true, hireStatus };
}

/**
 * Pay the creator. AI hires have no payee: the price is platform revenue. Human hires need
 * a Stripe account with payouts enabled; until then the hire stays "approved · release pending".
 */
export async function releaseHire(applicationId: string): Promise<boolean> {
  const app = await db.application.findUniqueOrThrow({ where: { id: applicationId }, include: { brief: true, creator: true } });
  if (app.hireStatus !== "approved") return false;
  const orgId = app.brief.organizationId;
  const simulated = !app.chargeRef;

  if (app.kind === "ai") {
    const { count } = await db.application.updateMany({ where: { id: app.id, hireStatus: "approved" }, data: { hireStatus: "released", releasedAt: new Date() } });
    if (count) await db.ledgerEntry.create({ data: { organizationId: orgId, applicationId: app.id, kind: "platform_revenue", amountCents: app.amountCents + app.feeCents, simulated } });
    return count > 0;
  }

  let transferRef: string | null = null;
  if (!simulated) {
    if (!app.creator?.stripeAccountId || !app.creator.payoutsEnabled) return false;
    transferRef = (await stripe.transferToCreator({ applicationId: app.id, amountCents: app.amountCents, destination: app.creator.stripeAccountId, chargeId: app.chargeRef! })).id;
  }
  const { count } = await db.application.updateMany({
    where: { id: app.id, hireStatus: "approved" },
    data: { hireStatus: "released", releasedAt: new Date(), transferRef },
  });
  if (!count) return false;
  await db.ledgerEntry.createMany({
    data: [
      { organizationId: orgId, applicationId: app.id, kind: "transfer", amountCents: app.amountCents, ref: transferRef, simulated },
      { organizationId: orgId, applicationId: app.id, kind: "platform_revenue", amountCents: app.feeCents, simulated },
    ],
  });
  return true;
}

/** Called when a creator's payouts become enabled: release everything waiting on them. */
export async function releasePendingFor(creatorId: string) {
  const waiting = await db.application.findMany({ where: { creatorId, hireStatus: "approved" }, select: { id: true } });
  for (const a of waiting) await releaseHire(a.id);
}

/** Cancel a hire before any video is delivered; money in escrow goes back to the brand. */
export async function cancelHire(actor: Actor, applicationId: string): Promise<Result> {
  if (actor.via === "api") return fail("Agents can't cancel paid hires. Ask the account owner.", 403);
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app) return fail("Hire not found", 404);
  if (app.hireStatus !== "awaiting_funding" && app.hireStatus !== "funded") return fail("A hire can only be cancelled before a video is delivered. Open a dispute instead.", 409);
  if (app.hireStatus === "funded" && app.chargeRef) await stripe.refundCharge({ applicationId: app.id, chargeId: app.chargeRef });
  const wasFunded = app.hireStatus === "funded";
  const { count } = await db.application.updateMany({ where: { id: app.id, hireStatus: app.hireStatus }, data: { hireStatus: "refunded", status: "rejected" } });
  if (!count) return fail("This hire changed; reload and try again.", 409);
  if (wasFunded) {
    await db.ledgerEntry.create({ data: { organizationId: actor.orgId, applicationId: app.id, kind: "refund", amountCents: app.amountCents + app.feeCents, ref: app.chargeRef, simulated: !app.chargeRef } });
  }
  await audit(actor.orgId, actor.userId, "hire.cancelled", "application", app.id);
  await notifyCreator(app.creatorId, { kind: "hire.cancelled", subject: `"${app.brief.title}" was cancelled`, body: `The brand cancelled this hire before delivery. Please don't start or continue work on it.`, link: CREATOR_LINK });
  return { ok: true };
}

/** Either side can freeze a hire for review by the UGC Market team. Money stays in escrow. */
export async function openDispute(by: { orgId: string; userId: string | null } | { creatorId: string }, applicationId: string, reason: unknown): Promise<Result> {
  const text = typeof reason === "string" ? reason.trim().slice(0, 2000) : "";
  if (text.length < 10) return fail("Explain what went wrong.");
  const where = "creatorId" in by ? { id: applicationId, creatorId: by.creatorId } : { id: applicationId, brief: { organizationId: by.orgId } };
  const app = await db.application.findFirst({ where, include: { brief: true } });
  if (!app) return fail("Hire not found", 404);
  const { count } = await db.application.updateMany({
    where: { id: app.id, hireStatus: { in: ["funded", "submitted", "revision_requested"] } },
    data: { hireStatus: "disputed", disputeReason: text },
  });
  if (!count) return fail("Only paid hires that aren't approved yet can be disputed.", 409);
  await audit(app.brief.organizationId, "creatorId" in by ? null : by.userId, "hire.disputed", "application", app.id);
  const n = { kind: "dispute.opened", subject: `Dispute opened on "${app.brief.title}"`, body: `Payment stays in escrow while the UGC Market team reviews it.\n\nReason: ${text}` };
  if ("creatorId" in by) await notifyOrg(app.brief.organizationId, { ...n, link: brandLink(app.brief.campaignId) });
  else await notifyCreator(app.creatorId, { ...n, link: CREATOR_LINK });
  await notifyAdmins({ ...n, link: "/admin/disputes" });
  return { ok: true };
}

export async function rateHire(actor: Actor, applicationId: string, rating: unknown): Promise<Result> {
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) return fail("Rate from 1 to 5.");
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app || app.kind !== "human" || !app.creatorId) return fail("Hire not found", 404);
  const { count } = await db.application.updateMany({ where: { id: app.id, hireStatus: "released", rating: null }, data: { rating: n } });
  if (!count) return fail("You can rate a creator once, after they've been paid.", 409);
  await db.creatorProfile.update({ where: { id: app.creatorId }, data: { ratingSum: { increment: n }, ratingCount: { increment: 1 } } });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* AI hires: the roster model's video is rendered by the video pipeline */
/* ------------------------------------------------------------------ */

/** Render a paid AI hire's video from one of the campaign's scripts. Paid hires don't use the plan's video quota. */
export async function produceAiVideo(actor: Actor, applicationId: string, scriptIndex: unknown): Promise<Result<{ jobId: string }>> {
  const app = await appForOrg(actor.orgId, applicationId);
  if (!app || app.kind !== "ai" || app.status !== "accepted" || !app.modelId || !app.style) return fail("AI hire not found. Accept the applicant first.", 404);
  if (app.hireStatus !== "funded" && app.hireStatus !== "revision_requested") return fail("Pay for this hire before producing its video.", 409);
  const i = Number(scriptIndex ?? 0);
  const scripts = ((await currentSections(app.brief.campaignId)).scripts?.content as { scripts?: unknown[] } | undefined)?.scripts ?? [];
  if (!Number.isInteger(i) || !scripts[i]) return fail("Generate the campaign's scripts first, then pick one.");
  if (app.videoJobId) {
    const prev = await db.aIJob.findUnique({ where: { id: app.videoJobId } });
    if (prev && (prev.status === "queued" || prev.status === "running")) return fail("This video is already rendering.", 409);
  }
  const input: VideoInput = { scriptIndex: i, modelId: app.modelId, style: app.style, billing: "marketplace" };
  const job = await db.aIJob.create({
    data: { organizationId: actor.orgId, campaignId: app.brief.campaignId, jobType: "video", inputData: { ...input, applicationId: app.id } as Prisma.InputJsonValue, outputData: {} },
  });
  await db.application.update({ where: { id: app.id }, data: { videoJobId: job.id } });
  await audit(actor.orgId, actor.userId, "hire.ai_video_started", "application", app.id);
  after(() => runVideoRender(job.id));
  return { ok: true, jobId: job.id };
}

/** Turn finished renders for AI hires into submissions the brand reviews like any other. */
export async function syncAiDeliveries(briefId: string) {
  const apps = await db.application.findMany({
    where: { briefId, kind: "ai", videoJobId: { not: null }, hireStatus: { in: ["funded", "revision_requested"] } },
  });
  for (const a of apps) {
    const job = await db.aIJob.findUnique({ where: { id: a.videoJobId! } });
    if (job?.status !== "succeeded") continue;
    const url = `/api/videos/${job.id}`;
    if (await db.submission.findFirst({ where: { applicationId: a.id, videoUrl: url } })) continue;
    const { count } = await db.application.updateMany({ where: { id: a.id, hireStatus: a.hireStatus }, data: { hireStatus: "submitted" } });
    if (count) await db.submission.create({ data: { applicationId: a.id, videoUrl: url, note: "Rendered by UGC Market. Carries the AI-generated label." } });
  }
}
