import * as ResolverModule from "@forge/resolver";
import { getConfig, saveConfig, ugc, ugcApi } from "./lib/ugc.js";
import { links } from "./lib/atlassian.js";
import { normaliseBaseUrl, rovoContext } from "./lib/text.js";
import { briefSummary, draftFromIssue as svcDraftFromIssue, draftFromPage as svcDraftFromPage, hireIssues, linkedBrief, resolveBriefId } from "./lib/service.js";

const SETTINGS_MODULES = new Set(["ugc-jira-settings", "ugc-confluence-settings"]);
const DECISIONS = new Set(["accept", "reject", "request_revision", "request_release"]);

/* ---------- UI resolvers (macro, issue panel, settings) ---------- */

// @forge/resolver is CommonJS; in an ES-module bundle its class may sit one "default" deeper.
const Resolver = ResolverModule.default?.default ?? ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

/** Where the UI is: a Confluence page or a Jira issue. */
function where(context) {
  const ext = context.extension ?? {};
  if (ext.issue?.key) return { kind: "issue", id: ext.issue.key, projectKey: ext.project?.key };
  const pageId = ext.content?.id ?? ext.contentId;
  if (pageId) return { kind: "page", id: String(pageId) };
  return null;
}

/** Turn thrown errors into `{ error }` so the UI can show them instead of a blank frame. */
const safe = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (e) {
    console.error(e);
    return { error: e?.message ?? "Something went wrong." };
  }
};

resolver.define("getStatus", safe(async ({ context }) => {
  const cfg = await getConfig();
  if (!cfg) return { connected: false };
  const at = where(context);
  if (!at) return { connected: true, error: "Open this on a Confluence page or a Jira issue." };
  const linked = await linkedBrief(at.kind, at.id);
  return { connected: true, at, link: linked?.link ?? null, brief: linked?.brief ?? null };
}));

resolver.define("draft", safe(async ({ payload, context }) => {
  const at = where(context);
  if (!at) return { error: "Open this on a Confluence page or a Jira issue." };
  const r = at.kind === "page" ? await svcDraftFromPage(at.id, payload) : await svcDraftFromIssue(at.id, payload);
  return { ok: true, approvalUrl: r.approval_url, briefId: r.brief_id };
}));

resolver.define("unlink", safe(async ({ context }) => {
  const at = where(context);
  if (at) await links.remove(at.kind, at.id);
  return { ok: true };
}));

resolver.define("decide", safe(async ({ payload, context }) => {
  if (!where(context)) return { error: "Open this on a Confluence page or a Jira issue." };
  const action = String(payload?.action ?? "");
  if (!DECISIONS.has(action)) return { error: "Unknown action." };
  const feedback = String(payload?.feedback ?? "").trim();
  if (action === "request_revision" && !feedback) return { error: "Add feedback for the creator." };
  return ugcApi.applicationAction(String(payload.applicationId), action, feedback ? { feedback } : {});
}));

resolver.define("createHireIssues", safe(async ({ context }) => {
  const at = where(context);
  if (at?.kind !== "issue") return { error: "Create hire tasks from a Jira issue." };
  const link = await links.get("issue", at.id);
  if (!link) return { error: "Draft a brief from this issue first." };
  return hireIssues(link.briefId, at.projectKey ?? at.id.split("-")[0], at.id);
}));

resolver.define("getSettings", safe(async ({ context }) => {
  if (!SETTINGS_MODULES.has(context.moduleKey)) return { error: "Not allowed here." };
  const cfg = await getConfig();
  return { baseUrl: cfg?.baseUrl ?? "", keyPrefix: cfg?.apiKey ? cfg.apiKey.slice(0, 11) : null, source: cfg?.source ?? null };
}));

resolver.define("saveSettings", safe(async ({ payload, context }) => {
  if (!SETTINGS_MODULES.has(context.moduleKey)) return { error: "Not allowed here." };
  const current = await getConfig();
  const baseUrl = normaliseBaseUrl(payload?.baseUrl);
  const apiKey = String(payload?.apiKey ?? "").trim() || current?.apiKey;
  if (!baseUrl) return { error: "Enter the UGC Market URL, starting with https://" };
  // Check the key works before saving it.
  const probe = await ugc("/api/v1/briefs", { config: { baseUrl, apiKey } });
  const saved = await saveConfig({ baseUrl, apiKey });
  return { ok: true, ...saved, briefs: probe?.briefs?.length ?? 0 };
}));

export const resolver_ = resolver.getDefinitions();
export { resolver_ as resolver };

/* ---------- Rovo actions ---------- */

const action = (fn) => async (payload, context) => {
  try {
    return await fn(payload ?? {}, rovoContext(payload, context));
  } catch (e) {
    console.error(e);
    return { error: e?.message ?? "The action failed." };
  }
};

export const draftFromPage = action(async (p, ctx) => {
  const pageId = p.pageId || ctx.pageId;
  if (!pageId) return { error: "Which Confluence page? Open it, or give its page ID." };
  const r = await svcDraftFromPage(String(pageId), p);
  return {
    brief_id: r.brief_id,
    status: r.status,
    approval_url: r.approval_url,
    drafted_from: r.source,
    brief: r.extracted,
    next: "Show the approval_url. The brief goes live only after an account owner approves it in UGC Market.",
  };
});

export const draftFromIssue = action(async (p, ctx) => {
  const issueKey = p.issueKey || ctx.issueKey;
  if (!issueKey) return { error: "Which Jira issue? Open it, or give its key (such as MKT-12)." };
  const r = await svcDraftFromIssue(String(issueKey).toUpperCase(), p);
  return {
    brief_id: r.brief_id,
    status: r.status,
    approval_url: r.approval_url,
    drafted_from: r.source,
    brief: r.extracted,
    next: "A comment with the approval link was added to the issue. The brief goes live only after an account owner approves it.",
  };
});

export const searchCreators = action(async (p) => {
  const { creators } = await ugcApi.searchCreators({ q: p.q, platform: p.platform, type: p.type, max_rate: p.maxRate });
  return {
    creators: (creators ?? []).slice(0, 15).map((c) => ({
      name: c.name,
      type: c.kind === "ai" ? "AI roster model" : "human creator",
      handle: c.handle,
      headline: c.headline,
      rate_usd: c.rate_usd,
      niches: c.niches,
      platforms: c.platforms,
      location: c.location,
      verified: c.verified,
      accepting_work: c.acceptingWork,
      rating: c.rating,
    })),
  };
});

export const listBriefs = action(async () => ugcApi.listBriefs());

export const getBrief = action(async (p, ctx) => briefSummary(await ugcApi.getBrief(await resolveBriefId(p.briefId, ctx))));

export const createHireIssues = action(async (p, ctx) => {
  const briefId = await resolveBriefId(p.briefId, ctx);
  const projectKey = (p.projectKey || ctx.projectKey || ctx.issueKey?.split("-")[0] || "").toUpperCase();
  return hireIssues(briefId, projectKey, ctx.issueKey);
});

export const requestRevision = action(async (p) => {
  if (!p.applicationId || !p.feedback) return { error: "applicationId and feedback are required." };
  return ugcApi.applicationAction(String(p.applicationId), "request_revision", { feedback: String(p.feedback) });
});
