import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { adfToText, storageToText, textToAdf, usd } from "./text.js";

const MAX_TEXT = 20000;

async function ok(res, what) {
  if (res.ok) return res.status === 204 ? null : res.json();
  const body = await res.text();
  throw new Error(`${what} failed (${res.status}): ${body.slice(0, 300)}`);
}

/** A Confluence page as plain text, read as the current user so page restrictions apply. */
export async function readPage(pageId) {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
    headers: { Accept: "application/json" },
  });
  const page = await ok(res, "Reading the Confluence page");
  const text = storageToText(page.body?.storage?.value ?? "").slice(0, MAX_TEXT);
  const base = page._links?.base ?? "";
  return { id: page.id, title: page.title, text, url: page._links?.webui ? `${base}${page._links.webui}` : "" };
}

/** A Jira issue as plain text (summary, description, labels), read as the current user. */
export async function readIssue(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,project,issuetype`, {
    headers: { Accept: "application/json" },
  });
  const issue = await ok(res, "Reading the Jira issue");
  const f = issue.fields ?? {};
  const text = [f.summary, adfToText(f.description), f.labels?.length ? `Labels: ${f.labels.join(", ")}` : ""]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_TEXT);
  return { key: issue.key, title: f.summary ?? issue.key, text, projectKey: f.project?.key, url: "" };
}

// Links between Atlassian content and UGC Market briefs, kept in this installation's storage.
const linkKey = (kind, id) => `link-${kind}-${String(id).replace(/[^A-Za-z0-9_-]/g, "_")}`;
export const links = {
  get: (kind, id) => kvs.get(linkKey(kind, id)),
  set: (kind, id, value) => kvs.set(linkKey(kind, id), { ...value, linkedAt: new Date().toISOString() }),
  remove: (kind, id) => kvs.delete(linkKey(kind, id)),
};

async function taskIssueTypeId(projectKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`, {
    headers: { Accept: "application/json" },
  });
  const data = await ok(res, "Reading the project's issue types");
  const types = (data.issueTypes ?? data.values ?? []).filter((t) => !t.subtask);
  const pick = types.find((t) => t.name === "Task") ?? types[0];
  if (!pick) throw new Error(`Project ${projectKey} has no issue type that can hold a UGC task.`);
  return pick.id;
}

const postIssue = (fields) =>
  api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });

/**
 * One Jira task per accepted creator on a brief. Idempotent: a hire that already has a task is skipped.
 * Returns created and existing issue keys.
 */
export async function createHireIssues(brief, projectKey, { parentIssueKey } = {}) {
  const hires = (brief.applications ?? []).filter((a) => a.status === "accepted");
  if (!hires.length) return { created: [], existing: [], message: "No accepted creators on this brief yet." };
  const typeId = await taskIssueTypeId(projectKey);
  const created = [];
  const existing = [];
  for (const h of hires) {
    const known = await kvs.get(`hire-issue-${h.id}`);
    if (known) {
      existing.push({ applicationId: h.id, issueKey: known.issueKey, name: h.name });
      continue;
    }
    const label = h.kind === "ai" ? "AI roster model" : "Human creator";
    const fields = {
      project: { key: projectKey },
      issuetype: { id: typeId },
      summary: `UGC video: ${h.name}${h.kind === "ai" ? " (AI)" : ""} · ${brief.title}`.slice(0, 250),
      labels: ["ugc-market", h.kind === "ai" ? "ugc-ai-creator" : "ugc-human-creator"],
      description: textToAdf([
        `${label} hired on the UGC Market brief "${brief.title}".`,
        `Fee: ${usd(h.amountCents)} · Hire status: ${h.hireLabel ?? h.hireStatus ?? "accepted"} · Revisions used: ${h.revisions ?? 0}/2`,
        brief.deliverables?.length ? `Deliverables: ${brief.deliverables.join("; ")}` : "",
        brief.approval_url ? { text: "Open the brief in UGC Market", href: brief.approval_url } : "",
        `UGC Market application ID: ${h.id}`,
      ]),
    };
    let res = await postIssue(fields);
    // Some projects don't have labels on the create screen; the task matters more than its labels.
    if (res.status === 400) {
      const { labels: _labels, ...rest } = fields;
      res = await postIssue(rest);
    }
    const issue = await ok(res, `Creating the Jira task for ${h.name}`);
    await kvs.set(`hire-issue-${h.id}`, { issueKey: issue.key, briefId: brief.id });
    if (parentIssueKey) await linkIssues(parentIssueKey, issue.key).catch(() => {});
    created.push({ applicationId: h.id, issueKey: issue.key, name: h.name });
  }
  return { created, existing };
}

async function linkIssues(from, to) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ type: { name: "Relates" }, inwardIssue: { key: from }, outwardIssue: { key: to } }),
  });
  await ok(res, "Linking issues");
}

/** Comment on an issue with the drafted brief so the whole team sees it in the activity feed. */
export async function commentBriefDrafted(issueKey, draft) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      body: textToAdf([
        `UGC brief drafted from this issue: "${draft.extracted?.title ?? "UGC brief"}" (${usd(Math.round((draft.extracted?.price_usd ?? 0) * 100))} per creator, ${draft.extracted?.slots ?? "?"} creators).`,
        "It goes live after an account owner approves it in UGC Market.",
        draft.approval_url ? { text: "Review and approve the brief", href: draft.approval_url } : "",
      ]),
    }),
  });
  await ok(res, "Commenting on the issue");
}
