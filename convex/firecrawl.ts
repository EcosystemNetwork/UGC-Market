/** Turning a Firecrawl scrape into the campaign wizard's product fields. Pure, so it can be tested without a network. */

export type ProductFields = {
  name: string;
  category: string;
  price: string;
  description: string;
  benefits: string;
  usps: string;
  limitations: string;
  images: string;
};

const list = (description: string) => ({ type: "array", items: { type: "string" }, description });

/** Request body for POST https://api.firecrawl.dev/v2/scrape. */
export function scrapeRequest(url: string) {
  return {
    url,
    onlyMainContent: true,
    timeout: 60000,
    formats: [
      "product",
      {
        type: "json",
        prompt:
          "Extract facts about the single product, app or website this page promotes, for a video ad brief. Use only what the page states. " +
          "Leave a field empty when the page doesn't say. Never add claims, results or statistics.",
        schema: {
          type: "object",
          properties: {
            name: { type: "string", description: "Product name without the store name" },
            category: { type: "string", description: "Short product category, e.g. Skincare" },
            price: { type: "string", description: "Current price with its currency symbol" },
            description: { type: "string", description: "What the product is and who it is for, in 2-4 plain sentences" },
            benefits: list("Benefits the page states, each under 15 words"),
            differentiators: list("What the page says sets it apart, each under 15 words"),
            limitations: list("Warnings, exclusions and disclaimers stated on the page"),
          },
        },
      },
    ],
  };
}

const clean = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
const lines = (x: unknown) => (Array.isArray(x) ? [...new Set(x.map((i) => clean(i, 200)).filter(Boolean))].slice(0, 8).join("\n") : "");
const obj = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
const arr = (x: unknown) => (Array.isArray(x) ? x : []);

/** Map a scrape's `data` to wizard fields. Page text is untrusted: every value is a trimmed, capped string. */
export function toProduct(data: unknown): ProductFields | null {
  const d = obj(data);
  const j = obj(d.json);
  const p = obj(d.product);
  const variants = arr(p.variants).map(obj);
  const price = obj(variants[0]?.price);
  const amount = typeof price.amount === "number" ? `${price.amount} ${clean(price.currency, 5)}`.trim() : "";
  const images = [...arr(p.images), ...variants.flatMap((v) => arr(v.images))]
    .map((i) => clean(typeof i === "string" ? i : obj(i).url, 1000))
    .filter((u) => /^https:\/\//.test(u));
  const out = {
    name: clean(j.name, 120) || clean(p.title, 120),
    category: clean(j.category, 80) || clean(p.category, 200).split(">").pop()!.trim(),
    price: clean(price.formatted, 40) || clean(j.price, 40) || amount,
    description: clean(j.description, 1500) || clean(p.description, 1500),
    benefits: lines(j.benefits),
    usps: lines(j.differentiators),
    limitations: lines(j.limitations),
    images: [...new Set(images)].slice(0, 5).join("\n"),
  };
  return out.name && out.description ? out : null;
}

/** A public web address, or null. Adds https:// when it is missing. */
export function pageUrl(raw: string): string | null {
  const text = raw.trim();
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || text.length > 2000) return null;
    return /^[a-z\d-]+(\.[a-z\d-]+)*\.[a-z][a-z\d-]+$/i.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

export function scrapeError(status: number): string {
  if (status === 401) return "Firecrawl rejected the API key. Check FIRECRAWL_API_KEY in Convex.";
  if (status === 402) return "The Firecrawl account is out of credits.";
  if (status === 429) return "Too many pages are being read right now. Try again in a minute.";
  return "Couldn't read that page. Check the link, or fill in the product yourself.";
}
