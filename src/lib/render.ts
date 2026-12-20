import { SECTION_META, SECTION_ORDER, type SectionKey } from "./campaign-schema";

/** "openingHook" -> "Opening hook" */
export function humanize(key: string): string {
  const special: Record<string, string> = { cta: "CTA", usps: "USPs", faq: "FAQ", closingCta: "Closing CTA", creatorFaq: "Creator FAQ", uniqueSellingPropositions: "Unique selling propositions" };
  if (special[key]) return special[key];
  const s = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function itemTitle(v: Record<string, unknown>): string | null {
  for (const k of ["title", "concept", "platform", "profile", "milestone", "phase", "deliverable", "criterion", "question", "scene", "issue"]) {
    if (typeof v[k] === "string" && v[k]) return v[k] as string;
  }
  if (typeof v.shot === "string" && typeof v.type === "string") return `Shot ${v.shot}: ${v.type}`;
  return null;
}

/** Generic structured content -> Markdown. */
export function toMarkdown(value: unknown, depth = 3): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v !== "object" || v === null)) return value.map((v) => `- ${v}`).join("\n");
    return value
      .map((v, i) => {
        const obj = v as Record<string, unknown>;
        const title = itemTitle(obj) ?? `Item ${i + 1}`;
        const rest = Object.entries(obj).filter(([, x]) => x !== title && x !== "");
        return `${"#".repeat(Math.min(depth, 6))} ${title}\n\n${rest.map(([k, x]) => fieldMd(k, x, depth + 1)).join("\n")}`;
      })
      .join("\n\n");
  }
  return Object.entries(value as Record<string, unknown>)
    .map(([k, x]) => fieldMd(k, x, depth))
    .join("\n\n");
}

function fieldMd(k: string, x: unknown, depth: number): string {
  if (x == null || x === "") return "";
  if (typeof x === "string" || typeof x === "number") {
    const str = String(x);
    return str.includes("\n") ? `**${humanize(k)}:**\n\n${str}\n` : `**${humanize(k)}:** ${str}`;
  }
  return `**${humanize(k)}**\n\n${toMarkdown(x, depth)}\n`;
}

export function campaignMarkdown(name: string, sections: Partial<Record<SectionKey, unknown>>): string {
  const parts = [`# ${name}`, ""];
  for (const key of SECTION_ORDER) {
    const content = sections[key];
    if (!content) continue;
    parts.push(`## ${SECTION_META[key].title}`, "", toMarkdown(content, 3), "");
  }
  return parts.join("\n");
}
