import { describe, expect, it, vi } from "vitest";

// Make the offline provider fail at the scripts stage, once per job, to exercise partial-failure handling.
vi.mock("@/lib/ai/provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/provider")>();
  return {
    ...actual,
    getProvider: () => {
      const real = actual.getProvider();
      return {
        ...real,
        staleAfterMinutes: real.staleAfterMinutes,
        structured: async (req: Parameters<typeof real.structured>[0]) => {
          if (req.stage === "scripts") throw new actual.ProviderError("Simulated outage at the scripts stage.");
          return real.structured(req);
        },
      };
    },
  };
});

const { db } = await import("@/lib/db");
const { currentSections } = await import("@/lib/sections");
const { getUsage } = await import("@/lib/plans");
const { createCampaign, generate, onboard, signUp } = await import("../harness");

describe("a generation that fails part-way (spec test 11)", () => {
  it("keeps earlier sections, reports a readable error, and doesn't count against the allowance", async () => {
    const u = await signUp("fail");
    await onboard(u);
    const id = await createCampaign(u);

    const { job } = await generate(u, id);
    expect(job?.status).toBe("failed");
    expect(job?.error).toBe("Simulated outage at the scripts stage.");

    const secs = await currentSections(id);
    expect(Object.keys(secs).sort()).toEqual(["concepts", "strategy"]);
    expect((await getUsage(u.orgId)).generations).toBe(0);
    const c = await db.campaign.findUniqueOrThrow({ where: { id } });
    expect(c.status).toBe("draft");
  });

  it("doesn't use up the last run of the month", async () => {
    const u = await signUp("fail-last");
    await onboard(u);
    const id = await createCampaign(u);
    // The free plan has 2 a month; one is already used.
    await db.aIJob.create({ data: { organizationId: u.orgId, campaignId: id, jobType: "generate", status: "succeeded", inputData: {}, outputData: {} } });

    expect((await generate(u, id)).job?.status).toBe("failed");
    expect((await getUsage(u.orgId)).generationsLeft).toBe(1);
    expect((await generate(u, id)).start.status).toBe(200);
  });
});
