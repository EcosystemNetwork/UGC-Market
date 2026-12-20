import { db } from "@/lib/db";
import { jsonStrings, styleLabel } from "@/lib/models";
import { PLATFORMS } from "@/lib/campaign-schema";
import { parseUsd } from "./fees";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30) || "creator";

/** A handle no creator or roster model uses, so /creators/<handle> is unambiguous. */
export async function uniqueHandle(name: string): Promise<string> {
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const h = i === 0 ? base : `${base}-${i + 1}`;
    const [c, m] = await Promise.all([db.creatorProfile.findUnique({ where: { handle: h } }), db.ugcModel.findUnique({ where: { slug: h } })]);
    if (!c && !m) return h;
  }
  return `${base}-${Date.now().toString(36)}`;
}

const list = (v: unknown, max = 12, len = 60): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().slice(0, len))
    .filter(Boolean)
    .slice(0, max);

/** Validate a creator's profile edit. Returns the data to save or an error message. */
export function parseProfile(b: Record<string, unknown> | null): { data: Record<string, unknown> } | { error: string } {
  if (!b) return { error: "Send the profile as JSON." };
  const displayName = String(b.displayName ?? "").trim().slice(0, 60);
  if (!displayName) return { error: "Add your display name." };
  const rateCents = parseUsd(b.rate);
  if (rateCents === null || rateCents < 0 || rateCents > 1_000_000) return { error: "Set your price per video in US dollars (0 to 10,000)." };
  const portfolio = list(b.portfolio, 8, 300);
  if (portfolio.some((u) => !/^https:\/\//.test(u))) return { error: "Portfolio links must start with https://" };
  const avatarUrl = String(b.avatarUrl ?? "").trim();
  if (avatarUrl && !/^https:\/\//.test(avatarUrl)) return { error: "The photo link must start with https://" };
  return {
    data: {
      displayName,
      headline: String(b.headline ?? "").trim().slice(0, 120),
      bio: String(b.bio ?? "").trim().slice(0, 1500),
      location: String(b.location ?? "").trim().slice(0, 80),
      country: String(b.country ?? "").trim().slice(0, 60),
      remote: b.remote !== false,
      niches: list(b.niches),
      platforms: list(b.platforms).filter((p) => (PLATFORMS as readonly string[]).includes(p)),
      languages: list(b.languages, 8, 30),
      portfolio,
      avatarUrl: avatarUrl || null,
      rateCents,
      acceptingWork: b.acceptingWork !== false,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Directory: human creators and AI roster models, one card shape      */
/* ------------------------------------------------------------------ */

export type DirectoryCard = {
  kind: "human" | "ai";
  handle: string;
  name: string;
  headline: string;
  location: string;
  remote: boolean;
  niches: string[];
  platforms: string[];
  languages: string[];
  rateCents: number | null; // humans' asking price; AI models are hired at the brief's price
  verified: boolean;
  activeRecently: boolean;
  acceptingWork: boolean;
  rating: { average: number; count: number } | null;
  imageUrl: string | null;
  styles: string[]; // AI: ready style labels
};

export type DirectoryQuery = { q?: string; niche?: string; platform?: string; type?: string; maxRate?: string | number; country?: string; verified?: boolean };

const WEEK = 7 * 24 * 60 * 60 * 1000;

export async function searchDirectory(query: DirectoryQuery, limit = 60): Promise<DirectoryCard[]> {
  const type = query.type === "human" || query.type === "ai" ? query.type : "all";
  const cards: DirectoryCard[] = [];

  if (type !== "ai") {
    const humans = await db.creatorProfile.findMany({ orderBy: [{ lastActiveAt: "desc" }], take: 500 });
    for (const p of humans) {
      cards.push({
        kind: "human",
        handle: p.handle,
        name: p.displayName,
        headline: p.headline,
        location: [p.location, p.country].filter(Boolean).join(", "),
        remote: p.remote,
        niches: jsonStrings(p.niches),
        platforms: jsonStrings(p.platforms),
        languages: jsonStrings(p.languages),
        rateCents: p.rateCents,
        verified: Boolean(p.verifiedAt),
        activeRecently: Date.now() - p.lastActiveAt.getTime() < WEEK,
        acceptingWork: p.acceptingWork,
        rating: p.ratingCount ? { average: Math.round((p.ratingSum / p.ratingCount) * 10) / 10, count: p.ratingCount } : null,
        imageUrl: p.avatarUrl,
        styles: [],
      });
    }
  }

  if (type !== "human") {
    const models = await db.ugcModel.findMany({
      where: { isCore: true, status: "active" },
      orderBy: { coreRank: "asc" },
      include: { styles: { where: { status: "ready" } } },
    });
    for (const m of models) {
      cards.push({
        kind: "ai",
        handle: m.slug,
        name: m.name,
        headline: m.bio.split(/(?<=[.!?])\s/)[0]?.slice(0, 140) ?? "",
        location: "",
        remote: true,
        niches: jsonStrings(m.niches),
        platforms: jsonStrings(m.platforms),
        languages: jsonStrings(m.languages),
        rateCents: null,
        verified: true, // platform-made, openly-AI character
        activeRecently: true,
        acceptingWork: m.styles.length > 0,
        rating: null,
        imageUrl: m.styles.find((s) => s.style === "realistic")?.previewUrl ?? m.styles[0]?.previewUrl ?? null,
        styles: m.styles.map((s) => styleLabel(s.style)),
      });
    }
  }

  const q = query.q?.trim().toLowerCase();
  const niche = query.niche?.trim().toLowerCase();
  const platform = query.platform?.trim().toLowerCase();
  const country = query.country?.trim().toLowerCase();
  const maxRate = query.maxRate === undefined || query.maxRate === "" ? null : parseUsd(query.maxRate);

  return cards
    .filter((c) => !q || [c.name, c.headline, ...c.niches].some((s) => s.toLowerCase().includes(q)))
    .filter((c) => !niche || c.niches.some((n) => n.toLowerCase().includes(niche)))
    .filter((c) => !platform || c.platforms.some((p) => p.toLowerCase() === platform))
    .filter((c) => !country || c.location.toLowerCase().includes(country))
    .filter((c) => maxRate === null || c.rateCents === null || c.rateCents <= maxRate)
    .filter((c) => !query.verified || c.verified)
    .slice(0, limit);
}
