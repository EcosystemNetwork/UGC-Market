/** Plain-text helpers for Confluence storage format and Jira ADF. No Forge imports, so they're unit-testable. */

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Confluence storage (XHTML) → readable plain text, keeping paragraph and list breaks. */
export function storageToText(html = "") {
  return html
    .replace(/<ac:structured-macro[\s\S]*?<\/ac:structured-macro>/g, (m) => (m.includes('ac:name="code"') ? "" : m))
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr|\/div|\/blockquote)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Atlassian Document Format → plain text. */
export function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (node.type === "mention") return node.attrs?.text ?? "";
  const inner = (node.content ?? []).map(adfToText).join("");
  if (node.type === "listItem") return `- ${inner.trim()}\n`;
  if (["paragraph", "heading", "blockquote", "codeBlock", "tableRow"].includes(node.type)) return `${inner}\n`;
  if (node.type === "tableCell" || node.type === "tableHeader") return `${inner.trim()} | `;
  return inner;
}

/** Minimal ADF document from paragraphs of plain text, with optional link lines. */
export function textToAdf(paragraphs) {
  return {
    type: "doc",
    version: 1,
    content: paragraphs.filter(Boolean).map((p) =>
      typeof p === "string"
        ? { type: "paragraph", content: [{ type: "text", text: p }] }
        : { type: "paragraph", content: [{ type: "text", text: p.text, marks: [{ type: "link", attrs: { href: p.href } }] }] },
    ),
  };
}

export const usd = (cents) => (cents == null ? "—" : `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);

/** Normalise a UGC Market base URL: https only, no trailing slash. Returns null when invalid. */
export function normaliseBaseUrl(raw) {
  try {
    const u = new URL(String(raw ?? "").trim());
    if (u.protocol !== "https:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Hire / Decline show for this application; after that only submitted videos need a decision. */
export const isAwaitingDecision = (app) => app.status === "applied";

/**
 * Where the user is when Rovo calls an action. Atlassian's docs show the context both inside the payload and
 * as a second argument, and an issue key that may be a number, so accept all of those.
 */
export function rovoContext(payload, second) {
  const c = payload?.context ?? second ?? {};
  const s = (v) => (v === undefined || v === null || v === "" ? undefined : String(v));
  return { pageId: s(c.confluence?.contentId), issueKey: s(c.jira?.issueKey), projectKey: s(c.jira?.projectKey) };
}
