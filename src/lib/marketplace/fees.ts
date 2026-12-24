/**
 * Marketplace money rules. All amounts are integer US cents.
 * The brand pays the creator's price plus a platform fee on top; the creator receives the full price.
 * AI models are ours, so they cost the normal per-second video price (never more than the brief offers) with no fee.
 */

/** Default platform fee: 18%, charged to the brand. Override with MARKETPLACE_FEE_BPS (basis points). */
export const DEFAULT_FEE_BPS = 1800;

export function feeBps(): number {
  const v = Number(process.env.MARKETPLACE_FEE_BPS);
  return Number.isInteger(v) && v >= 0 && v <= 5000 ? v : DEFAULT_FEE_BPS;
}

/** Fee on a price, rounded to the nearest cent. */
export function feeFor(priceCents: number, bps: number): number {
  return Math.round((priceCents * bps) / 10_000);
}

export const MIN_PRICE_CENTS = 1_000; // $10 per creator
export const MAX_PRICE_CENTS = 1_000_000; // $10,000 per creator
export const MAX_SLOTS = 200;
export const MAX_REVISIONS = 2;
/** Each revision of an AI hire is a full new render, so its per-second price covers one. */
export const MAX_AI_REVISIONS = 1;

/** Days a brand has to review a delivered video before it's approved automatically (MARKETPLACE_REVIEW_DAYS). */
export function reviewDays(): number {
  const v = Number(process.env.MARKETPLACE_REVIEW_DAYS);
  return Number.isFinite(v) && v > 0 && v <= 30 ? v : 4;
}

export function usd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });
}

/** "$250", "250", "250.50" → 25050 cents; anything else → null. */
export function parseUsd(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v !== "string") return null;
  const n = parseFloat(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const BRIEF_STATUSES = ["draft", "pending_approval", "open", "closed", "cancelled"] as const;
export type BriefStatus = (typeof BRIEF_STATUSES)[number];
export const OPEN_TO = ["all", "human", "ai"] as const;
export type OpenTo = (typeof OPEN_TO)[number];

export const HIRE_LABELS: Record<string, string> = {
  awaiting_funding: "Awaiting payment",
  funded: "Paid into escrow · in production",
  submitted: "Video submitted · review it",
  revision_requested: "Revision requested",
  approved: "Approved · release pending",
  released: "Paid out",
  refunded: "Refunded",
  disputed: "In dispute",
};

export const BRIEF_LABELS: Record<string, string> = {
  draft: "Draft",
  pending_approval: "Waiting for your approval",
  open: "Open for applications",
  closed: "Closed",
  cancelled: "Cancelled",
};
