import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";

// The real Anthropic provider with the network call stubbed, so the usage plumbing is exercised end to end.
const requests: { output_config: unknown; messages: { content: string }[] }[] = [];
let refuseAt = Infinity;
vi.mock("@/lib/ai/provider", async (importOriginal) => {
  process.env.AI_PROVIDER = "anthropic";
  process.env.ANTHROPIC_API_KEY = "test-key-never-sent";
  const actual = await importOriginal<typeof import("@/lib/ai/provider")>();
  const real = actual.getProvider();
  let pending: (() => unknown) | null = null;
  const client = (real as unknown as { client: Anthropic }).client;
  client.beta.messages.parse = (async (req: (typeof requests)[number]) => {
    requests.push(req);
    const refused = requests.length === refuseAt;
    return {
      stop_reason: refused ? "refusal" : "end_turn",
      parsed_output: pending!(),
      usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 3, cache_creation_input_tokens: null },
    };
  }) as never;
  return {
    ...actual,
    getProvider: () => ({
      id: real.id,
      staleAfterMinutes: real.staleAfterMinutes,
      structured: (req: Parameters<typeof real.structured>[0]) => {
        pending = req.mock;
        return real.structured(req);
      },
    }),
  };
});

const { db } = await import("@/lib/db");
const { ScriptsSchema } = await import("@/lib/campaign-schema");
const { currentSections } = await import("@/lib/sections");
const selection = await import("@/app/api/campaigns/[id]/selections/[key]/route");
const rebuildRoute = await import("@/app/api/campaigns/[id]/rebuild/route");
const { call, createCampaign, flushJobs, generate, onboard, signUp } = await import("../harness");

describe("Claude usage on jobs", () => {
  it("adds up every call, and sends only the picked script to the sections built from it", async () => {
    const u = await signUp("usage");
    await onboard(u);
    const id = await createCampaign(u);
    const { start, job } = await generate(u, id);
    expect(job?.error).toBeNull();
    const row = await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } });
    expect(row).toMatchObject({ inputTokens: 1100, outputTokens: 110, cacheReadTokens: 33, cacheWriteTokens: 0 });

    const secs = await currentSections(id);
    const [first, second] = ScriptsSchema.parse(secs.scripts!.content).scripts;
    await call(selection.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { itemIndex: 1, version: 1 } });
    requests.length = 0;
    const r = await call(rebuildRoute.POST, { params: { id }, body: { keys: ["shotList", "deliverables", "brief"] } });
    await flushJobs();
    expect(await db.aIJob.findUniqueOrThrow({ where: { id: r.body.jobId } })).toMatchObject({ status: "succeeded", inputTokens: 300, outputTokens: 30 });
    expect(requests).toHaveLength(3);
    for (const req of requests) {
      const prompt = req.messages[0].content;
      expect(prompt).toContain("## Selected script (build around this)");
      expect(prompt).toContain(second.title);
      expect(prompt).not.toContain(first.title);
    }
  });

  it("records what a failed job spent, including the refused call", async () => {
    const u = await signUp("usage-fail");
    await onboard(u);
    const id = await createCampaign(u);
    requests.length = 0;
    refuseAt = 4;
    const { start, job } = await generate(u, id);
    refuseAt = Infinity;
    expect(job?.status).toBe("failed");
    expect(await db.aIJob.findUniqueOrThrow({ where: { id: start.body.jobId } })).toMatchObject({ inputTokens: 400, outputTokens: 40 });
  });
});
