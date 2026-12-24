import "server-only";
import { z } from "zod";
import { getProvider } from "@/lib/ai/provider";

/** Fields of a paid brief, extracted from a free-form document (product spec, launch plan, campaign page). */
export const DocumentBrief = z.object({
  title: z.string().min(1).max(120),
  product: z.string().min(1).max(120),
  description: z.string().min(1).max(4000),
  audience: z.string().max(500),
  deliverables: z.array(z.string().max(120)).max(8),
  platforms: z.array(z.string().max(40)).max(8),
  niches: z.array(z.string().max(60)).max(5),
  price_usd: z.number().min(0).max(100000),
  slots: z.number().int().min(1).max(50),
});
export type DocumentBrief = z.infer<typeof DocumentBrief>;

const PLATFORMS = ["TikTok", "Instagram Reels", "YouTube Shorts", "YouTube", "Facebook", "Pinterest", "X", "LinkedIn"];

const SYSTEM = `You turn internal product documents into a paid brief for UGC (user-generated content) creators.
Rules:
- Use only facts stated in the document. Never invent product claims, results, statistics or testimonials.
- description: what the product is and what the videos should show, written for a creator, 2-5 short paragraphs.
- platforms: choose only from ${PLATFORMS.join(", ")}. Default to TikTok and Instagram Reels if none is implied.
- deliverables: concrete items such as "1 x 30s vertical video" or "3 hook variations".
- price_usd: the per-creator fee if the document states a budget (divide a total by the number of creators); otherwise 150.
- slots: number of creators if stated; otherwise 3.`;

function mock(text: string, title: string): DocumentBrief {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const head = (title || lines[0] || "Product launch").slice(0, 120);
  const price = text.match(/\$\s?(\d[\d,]*)/);
  const slots = text.match(/(\d+)\s+(?:creators|videos|influencers)/i);
  const count = slots ? Math.max(1, Math.min(50, Number(slots[1]))) : 3;
  const amount = price ? Math.min(100000, Number(price[1].replace(/,/g, ""))) : 0;
  // "Budget: $900 for 3 creators" is a total; "$150 per creator/video" is already per creator.
  const isTotal = /budget|total/i.test(text) && !/\$\s?[\d,]+\s*(?:usd\s*)?(?:each\b|(?:per|\/|a|for each)\s*(?:creator|video|influencer))/i.test(text);
  const perCreator = amount ? Math.round((isTotal ? amount / count : amount) * 100) / 100 : 150;
  const mentioned = PLATFORMS.filter((p) => text.toLowerCase().includes(p.toLowerCase())).slice(0, 4);
  return {
    title: (/\bugc\b/i.test(head) ? head : `UGC brief: ${head}`).slice(0, 120),
    product: head.slice(0, 120),
    description: lines.slice(0, 6).join("\n\n").slice(0, 4000) || head,
    audience: "",
    deliverables: ["1 x 30s vertical video"],
    platforms: mentioned.length ? mentioned : ["TikTok", "Instagram Reels"],
    niches: [],
    price_usd: perCreator,
    slots: count,
  };
}

export async function extractBriefFromDocument(text: string, title = ""): Promise<DocumentBrief> {
  const out = await getProvider().structured({
    stage: "document brief",
    schema: DocumentBrief,
    system: SYSTEM,
    prompt: `Document title: ${title || "(none)"}\n\n<document>\n${text}\n</document>`,
    mock: () => mock(text, title),
    effort: "low",
  });
  return { ...out, platforms: out.platforms.filter((p) => PLATFORMS.includes(p)) };
}
