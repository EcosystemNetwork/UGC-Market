import { commentBriefDrafted, createHireIssues, links, readIssue, readPage } from "./atlassian.js";
import { ugcApi } from "./ugc.js";

/** Shared by the Rovo actions and the macro / issue panel resolvers. */

const num = (v) => (v === undefined || v === null || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
const openTo = (v) => (["all", "human", "ai"].includes(v) ? v : undefined);

export async function draftFromPage(pageId, opts = {}) {
  const page = await readPage(pageId);
  if (page.text.length < 40) throw new Error("This page doesn't have enough text to draft a brief from. Add the product, audience and what the videos should show.");
  const draft = await ugcApi.draftFromDocument({
    text: page.text,
    title: page.title,
    source_url: page.url || undefined,
    price_usd: num(opts.priceUsd),
    slots: num(opts.slots),
    open_to: openTo(opts.openTo),
  });
  await links.set("page", page.id, { briefId: draft.brief_id, approvalUrl: draft.approval_url, title: draft.extracted?.title });
  return { source: { kind: "page", id: page.id, title: page.title }, ...draft };
}

export async function draftFromIssue(issueKey, opts = {}) {
  const issue = await readIssue(issueKey);
  if (issue.text.length < 40) throw new Error("This issue doesn't have enough detail to draft a brief from. Add a description of the product and the videos you want.");
  const draft = await ugcApi.draftFromDocument({
    text: issue.text,
    title: issue.title,
    price_usd: num(opts.priceUsd),
    slots: num(opts.slots),
    open_to: openTo(opts.openTo),
  });
  await links.set("issue", issue.key, { briefId: draft.brief_id, approvalUrl: draft.approval_url, title: draft.extracted?.title });
  await commentBriefDrafted(issue.key, draft).catch(() => {});
  return { source: { kind: "issue", id: issue.key, title: issue.title }, ...draft };
}

export async function linkedBrief(kind, id) {
  const link = await links.get(kind, id);
  if (!link) return null;
  try {
    return { link, brief: await ugcApi.getBrief(link.briefId) };
  } catch (e) {
    if (e.status === 404) {
      await links.remove(kind, id);
      return null;
    }
    throw e;
  }
}

export async function resolveBriefId(briefId, ctx) {
  if (briefId) return briefId;
  if (ctx.issueKey) {
    const l = await links.get("issue", ctx.issueKey);
    if (l) return l.briefId;
  }
  if (ctx.pageId) {
    const l = await links.get("page", ctx.pageId);
    if (l) return l.briefId;
  }
  const { briefs } = await ugcApi.listBriefs();
  if (briefs?.length) return briefs[0].id;
  throw new Error("No UGC brief found. Draft one from a Confluence page or Jira issue first.");
}

export async function hireIssues(briefId, projectKey, parentIssueKey) {
  if (!projectKey) throw new Error("Tell me which Jira project should hold the tasks (its key, such as MKT).");
  const brief = await ugcApi.getBrief(briefId);
  return { brief: { id: brief.id, title: brief.title }, ...(await createHireIssues(brief, projectKey, { parentIssueKey })) };
}

/** Compact brief summary for Rovo: fewer tokens, no image URLs. */
export function briefSummary(b) {
  return {
    id: b.id,
    title: b.title,
    status: b.statusLabel ?? b.status,
    price_per_creator_usd: b.priceCents / 100,
    slots: b.slots,
    hired: b.hired,
    open_to: b.openTo,
    approval_url: b.approval_url,
    application_deadline: b.applicationDeadline,
    submission_deadline: b.submissionDeadline,
    applicants: (b.applications ?? []).map((a) => ({
      application_id: a.id,
      name: a.name,
      type: a.kind === "ai" ? "AI roster model" : "human creator",
      status: a.status,
      hire_status: a.hireLabel,
      revisions_used: a.revisions,
      latest_video: a.submissions?.at(-1)?.videoUrl ?? null,
      pitch: a.pitch?.slice(0, 200) ?? null,
    })),
  };
}
