import "server-only";
import { db } from "./db";
import { MODEL_STYLE_KEYS, styleLabel } from "./models";

/** A roster creator as the public storefront shows them. */
export type ShowcaseCreator = {
  slug: string;
  rank: number;
  name: string;
  ageRange: string;
  niches: string[];
  platforms: string[];
  portrait: string;
  looks: { style: string; label: string; url: string }[];
};

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Niche tags short enough to read as tags; LOAR sometimes stores a sentence instead. */
const tidy = (xs: string[]) => xs.filter((x) => x.length <= 28).map((x) => x.charAt(0).toUpperCase() + x.slice(1));

/** Active core creators that have a realistic portrait, in roster order. Never throws: the homepage must render without a DB. */
export async function getShowcase(): Promise<{ creators: ShowcaseCreator[]; total: number }> {
  try {
    const models = await db.ugcModel.findMany({
      where: { isCore: true, status: "active" },
      orderBy: { coreRank: "asc" },
      include: { styles: { where: { status: "ready" } } },
    });
    const creators = models.flatMap((m): ShowcaseCreator[] => {
      const portrait = m.styles.find((s) => s.style === "realistic")?.previewUrl;
      if (!portrait) return [];
      const looks = m.styles
        .filter((s) => s.previewUrl)
        .sort((a, b) => MODEL_STYLE_KEYS.indexOf(a.style as never) - MODEL_STYLE_KEYS.indexOf(b.style as never))
        .map((s) => ({ style: s.style, label: styleLabel(s.style), url: s.previewUrl! }));
      return [{
        slug: m.slug,
        rank: m.coreRank ?? 0,
        name: m.name,
        ageRange: m.ageRange,
        niches: tidy(asList(m.niches)),
        platforms: asList(m.platforms),
        portrait,
        looks,
      }];
    });
    return { creators, total: models.length };
  } catch {
    return { creators: [], total: 0 };
  }
}
