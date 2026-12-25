import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/rate-limit";
import { emptyInput } from "@/lib/campaign-schema";
import { derivedColumns } from "@/lib/campaigns";
import { searchDirectory } from "./creators";
import { brandBriefView } from "./views";
import { closeBrief, decideApplication, openDispute, publishBrief, reviewSubmission, saveBrief, type Actor } from "./service";
import type { AgentCtx } from "./apikeys";
import { extractBriefFromDocument } from "./from-document";

/**
 * What an AI agent can do with an API key. The same functions back REST (/api/v1) and MCP (/api/mcp).
 * Agents can search, draft briefs, shortlist and request changes. Publishing, paying and releasing money
 * always wait for a person in the app: the agent gets an approval link to show its owner.
 */

type Args = Record<string, unknown>;
export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string; status: number };

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type ToolDef = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  run: (agent: AgentCtx, args: Args, base: string) => Promise<ToolResult>;
};

const actorFor = (agent: AgentCtx): Actor => ({ orgId: agent.orgId, userId: null, via: "api" });
const approvalUrl = (base: string, campaignId: string) => `${base}/campaigns/${campaignId}#brief`;

async function briefOf(agent: AgentCtx, briefId: unknown) {
  return db.brief.findFirst({ where: { id: str(briefId, 40), organizationId: agent.orgId } });
}

const S = { type: "string" } as const;

export const TOOLS: ToolDef[] = [
  {
    name: "search_creators",
    description:
      "Search UGC creators: real human creators and openly-AI roster models. Filter by text, niche, platform, type (human | ai | all), max_rate (USD per video, humans only) and country.",
    inputSchema: {
      type: "object",
      properties: { q: S, niche: S, platform: S, type: { type: "string", enum: ["all", "human", "ai"] }, max_rate: { type: "number" }, country: S },
    },
    run: async (_a, args) => {
      const cards = await searchDirectory({
        q: str(args.q),
        niche: str(args.niche),
        platform: str(args.platform),
        type: str(args.type),
        maxRate: typeof args.max_rate === "number" ? args.max_rate : undefined,
        country: str(args.country),
      }, 25);
      return { ok: true, data: { creators: cards.map((c) => ({ ...c, rate_usd: c.rateCents === null ? null : c.rateCents / 100 })) } };
    },
  },
  {
    name: "list_briefs",
    description: "List this account's paid briefs with status, price, slots and applicant counts.",
    inputSchema: { type: "object", properties: {} },
    run: async (agent) => {
      const rows = await db.brief.findMany({
        where: { organizationId: agent.orgId },
        orderBy: { updatedAt: "desc" },
        take: 50,
        include: { _count: { select: { applications: true } } },
      });
      return {
        ok: true,
        data: { briefs: rows.map((b) => ({ id: b.id, title: b.title, status: b.status, price_usd: b.priceCents / 100, slots: b.slots, applicants: b._count.applications })) },
      };
    },
  },
  {
    name: "create_brief",
    description:
      "Draft a paid UGC brief and submit it for the account owner's approval. It goes live only after a person approves it in the app; the response has the approval_url to show them. price_usd is paid to each human creator; the platform fee is added on top for the brand. AI models cost the standard per-second video price instead, never more than price_usd, with no fee.",
    inputSchema: {
      type: "object",
      required: ["title", "product", "description", "price_usd", "slots"],
      properties: {
        title: S,
        product: { type: "string", description: "Product name" },
        description: { type: "string", description: "What the product is and what the videos should show" },
        audience: S,
        deliverables: { type: "array", items: S },
        platforms: { type: "array", items: S, description: "TikTok, Instagram Reels, YouTube Shorts, YouTube, Facebook, Pinterest, X, LinkedIn" },
        niches: { type: "array", items: S },
        price_usd: { type: "number" },
        slots: { type: "integer" },
        open_to: { type: "string", enum: ["all", "human", "ai"] },
        application_deadline: { type: "string", description: "YYYY-MM-DD" },
        submission_deadline: { type: "string", description: "YYYY-MM-DD" },
      },
    },
    run: async (agent, args, base) => {
      const title = str(args.title, 120);
      const product = str(args.product, 120);
      const description = str(args.description, 4000);
      if (!title || !product || !description) return { ok: false, error: "title, product and description are required.", status: 400 };
      const input = emptyInput();
      input.product.name = product;
      input.product.description = description;
      input.product.category = Array.isArray(args.niches) ? str(args.niches[0], 60) : "";
      input.audience.demographics = str(args.audience, 500);
      input.config.name = title;
      input.config.platforms = Array.isArray(args.platforms) ? args.platforms.map((p) => str(p, 40)) : [];
      input.config.deliverables = Array.isArray(args.deliverables) ? args.deliverables.map((d) => str(d, 120)) : [];
      input.config.creatorCount = String(args.slots ?? "");
      input.config.applicationDeadline = str(args.application_deadline, 10);
      input.config.submissionDeadline = str(args.submission_deadline, 10);
      input.config.compensationType = "Fixed payment";
      const campaign = await db.campaign.create({
        data: { organizationId: agent.orgId, input: input as unknown as Prisma.InputJsonValue, status: "draft", ...derivedColumns(input) },
      });
      await audit(agent.orgId, null, "campaign.created_by_agent", "campaign", campaign.id);
      const actor = actorFor(agent);
      const saved = await saveBrief(actor, campaign.id, {
        title,
        summary: [description, input.audience.demographics && `Audience: ${input.audience.demographics}`].filter(Boolean).join("\n\n"),
        deliverables: args.deliverables,
        platforms: args.platforms,
        niches: args.niches,
        price: args.price_usd,
        slots: args.slots,
        openTo: args.open_to ?? "all",
        applicationDeadline: args.application_deadline,
        submissionDeadline: args.submission_deadline,
      });
      if (!saved.ok) {
        await db.campaign.delete({ where: { id: campaign.id } });
        return saved;
      }
      const pub = await publishBrief(actor, saved.briefId);
      if (!pub.ok) return pub;
      return {
        ok: true,
        data: {
          brief_id: saved.briefId,
          status: pub.status,
          approval_url: approvalUrl(base, campaign.id),
          next: "Show the approval_url to the account owner. The brief goes live once they approve it.",
        },
      };
    },
  },
  {
    name: "draft_brief_from_document",
    description:
      "Turn a product spec, launch plan or campaign page (plain text) into a paid UGC brief draft. " +
      "Claude extracts title, product, audience, deliverables and platforms; you may override price_usd and slots. Like create_brief, it waits for the owner's approval.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        text: { type: "string", description: "The document's plain text (max 20,000 characters)" },
        title: { type: "string", description: "Document title, used as a hint" },
        source_url: { type: "string", description: "Link back to the source document; kept in the brief summary" },
        price_usd: { type: "number" },
        slots: { type: "integer" },
        open_to: { type: "string", enum: ["all", "human", "ai"] },
      },
    },
    run: async (agent, args, base) => {
      const text = str(args.text, 20000);
      if (text.length < 40) return { ok: false, error: "text is too short to draft a brief from (40 characters minimum).", status: 400 };
      // Each draft is a paid model call and sign-up is open, so cap it per organization.
      if (!rateLimit(`draft-doc:${agent.orgId}`, 20, 60 * 60_000).ok) return { ok: false, error: "Limit reached: 20 document drafts an hour. Try again later.", status: 429 };
      let extracted;
      try {
        extracted = await extractBriefFromDocument(text, str(args.title, 200));
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "Couldn't read the document.", status: 502 };
      }
      const source = str(args.source_url, 500);
      const createBrief = findTool("create_brief")!;
      const r = await createBrief.run(agent, {
        ...extracted,
        description: source ? `${extracted.description}\n\nSource: ${source}` : extracted.description,
        price_usd: typeof args.price_usd === "number" ? args.price_usd : extracted.price_usd,
        slots: typeof args.slots === "number" ? args.slots : extracted.slots,
        open_to: args.open_to ?? "all",
      }, base);
      return r.ok ? { ok: true, data: { ...(r.data as object), extracted } } : r;
    },
  },
  {
    name: "get_brief",
    description: "A brief with its applicants (human and AI), hires, submitted videos and payment status.",
    inputSchema: { type: "object", required: ["brief_id"], properties: { brief_id: S } },
    run: async (agent, args, base) => {
      const b = await briefOf(agent, args.brief_id);
      if (!b) return { ok: false, error: "Brief not found", status: 404 };
      const view = await brandBriefView(b.id);
      return { ok: true, data: { ...view, approval_url: approvalUrl(base, b.campaignId) } };
    },
  },
  {
    name: "accept_application",
    description: "Hire an applicant. Payment into escrow then waits for the account owner in the app.",
    inputSchema: { type: "object", required: ["application_id"], properties: { application_id: S } },
    run: async (agent, args) => wrap(await decideApplication(actorFor(agent), str(args.application_id, 40), "accept")),
  },
  {
    name: "reject_application",
    description: "Decline a pending applicant.",
    inputSchema: { type: "object", required: ["application_id"], properties: { application_id: S } },
    run: async (agent, args) => wrap(await decideApplication(actorFor(agent), str(args.application_id, 40), "reject")),
  },
  {
    name: "request_revision",
    description: "Send a submitted video back with feedback (each hire allows 2 revisions).",
    inputSchema: { type: "object", required: ["application_id", "feedback"], properties: { application_id: S, feedback: S } },
    run: async (agent, args) => wrap(await reviewSubmission(actorFor(agent), str(args.application_id, 40), "revision", args.feedback)),
  },
  {
    name: "request_release",
    description: "Recommend approving a submitted video. The account owner approves and releases payment in the app.",
    inputSchema: { type: "object", required: ["application_id"], properties: { application_id: S } },
    run: async (agent, args) => wrap(await reviewSubmission(actorFor(agent), str(args.application_id, 40), "approve", "")),
  },
  {
    name: "open_dispute",
    description: "Freeze a paid hire for review by the UGC Market team. Money stays in escrow.",
    inputSchema: { type: "object", required: ["application_id", "reason"], properties: { application_id: S, reason: S } },
    run: async (agent, args) => wrap(await openDispute({ orgId: agent.orgId, userId: null }, str(args.application_id, 40), args.reason)),
  },
  {
    name: "close_brief",
    description: "Stop taking applications. Accepted hires continue.",
    inputSchema: { type: "object", required: ["brief_id"], properties: { brief_id: S } },
    run: async (agent, args) => {
      const b = await briefOf(agent, args.brief_id);
      if (!b) return { ok: false, error: "Brief not found", status: 404 };
      return wrap(await closeBrief(actorFor(agent), b.id));
    },
  },
];

function wrap(r: { ok: true } | { ok: false; error: string; status: number }): ToolResult {
  if (!r.ok) return r;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { ok, ...rest } = r as { ok: true } & Record<string, unknown>;
  return { ok: true, data: { ok: true, ...rest } };
}

export function findTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}
