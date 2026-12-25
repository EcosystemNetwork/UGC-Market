/**
 * The whole price list. Pure data and math, so client components can import it too.
 *
 * Finished AI video is sold by the second: a 30-second ad and a 20-minute explainer use the same rate.
 * Plans include seconds every month; seconds can also be bought on their own. Previews are free.
 */

export type PlanId = "free" | "starter" | "growth" | "agency";

export type Plan = {
  name: string;
  price: number;
  /** Finished video included each month. */
  secondsPerMonth: number;
  /** Fair-use caps. Writing is included in every plan and never sold separately. */
  generationsPerMonth: number;
  aiActionsPerMonth: number;
  templates: number;
  features: string[];
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    name: "Free",
    price: 0,
    secondsPerMonth: 0,
    generationsPerMonth: 2,
    aiActionsPerMonth: 20,
    templates: 2,
    features: ["Unlimited free video previews", "Campaign writing for 2 campaigns / month", "20 AI edits / month", "2 saved templates"],
  },
  starter: {
    name: "Starter",
    price: 19,
    secondsPerMonth: 60,
    generationsPerMonth: 15,
    aiActionsPerMonth: 200,
    templates: 25,
    features: ["Unlimited free video previews", "Campaign writing for up to 15 campaigns / month", "200 AI edits / month", "25 saved templates"],
  },
  growth: {
    name: "Growth",
    price: 59,
    secondsPerMonth: 200,
    generationsPerMonth: 60,
    aiActionsPerMonth: 1000,
    templates: 200,
    features: ["Unlimited free video previews", "Campaign writing for up to 60 campaigns / month", "1,000 AI edits / month", "200 saved templates"],
  },
  agency: {
    name: "Agency",
    price: 149,
    secondsPerMonth: 540,
    generationsPerMonth: 250,
    aiActionsPerMonth: 5000,
    templates: 1000,
    features: ["Unlimited free video previews", "Campaign writing for up to 250 campaigns / month", "5,000 AI edits / month", "1,000 saved templates"],
  },
};
export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export function isPlanId(p: string): p is PlanId {
  return Object.hasOwn(PLANS, p);
}

/** Pay-as-you-go price of one finished second, in US cents. */
export const CENTS_PER_SECOND = 35;

/**
 * What one finished second costs us, in US cents: video model 15 (Veo 3.1 Fast, 720p with speech; an estimate
 * until a real Pollo invoice confirms it), voice changer 0.2 (ElevenLabs, $0.12/min), and about 0.8 for
 * the product frame, script writing and retried clips. Every price below stays above this.
 */
export const COST_CENTS_PER_SECOND = 16;

/** Extra seconds. They never expire and are used after the plan's included seconds. */
export const SECOND_PACKS = [
  { key: "min1", seconds: 60, price: 21 },
  { key: "min5", seconds: 300, price: 99 },
  { key: "min20", seconds: 1200, price: 360 },
] as const;
export type SecondPack = (typeof SECOND_PACKS)[number];
export function findPack(key: unknown): SecondPack | undefined {
  return SECOND_PACKS.find((p) => p.key === key);
}

export const MIN_VIDEO_SECONDS = 8;
export const MAX_VIDEO_SECONDS = 20 * 60;
export const DEFAULT_VIDEO_SECONDS = 30;
/** Free previews stop here, however long the final will be. */
export const MAX_PREVIEW_SECONDS = 60;
export const VIDEO_LENGTHS = [15, 30, 45, 60, 120, 300, 600, 900, 1200] as const;

/** An AI model hired through a brief delivers one video of this length at the same per-second price. */
export const AI_HIRE_SECONDS = 30;
export const AI_HIRE_CENTS = AI_HIRE_SECONDS * CENTS_PER_SECOND;

/** 45 → "45 sec", 300 → "5 min", 200 → "3 min 20 sec". */
export function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return [m ? `${m} min` : "", r || !m ? `${r} sec` : ""].filter(Boolean).join(" ");
}

/** Dollars for a number of cents: 1050 → "$10.50", 10500 → "$105". */
export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
}
