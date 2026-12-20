import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SECTION_ORDER, SECTION_SCHEMAS } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import * as campaign from "@/app/api/campaigns/[id]/route";
import * as generateRoute from "@/app/api/campaigns/[id]/generate/route";
import * as section from "@/app/api/campaigns/[id]/sections/[key]/route";
import { afterQueue, as, call, completeInput, createCampaign, flushJobs, generate, onboard, signUp } from "../harness";

async function brand() {
  const u = await signUp("gen");
  await onboard(u);
  return u;
}

describe("generation", () => {
  it("is blocked with the list of missing fields until the wizard is complete (spec test 6)", async () => {
    const u = await brand();
    const id = await createCampaign(u, completeInput((i) => {
      i.objectives = [];
      i.config.compensationType = "";
    }));
    const res = await call(generateRoute.POST, { params: { id } });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("At least one campaign objective");
    expect(res.body.error).toContain("Compensation type");
    expect(await db.aIJob.count({ where: { campaignId: id } })).toBe(0);
  });

  it("produces all nine sections, each valid against its schema (spec tests 8 and 9)", async () => {
    const u = await brand();
    const id = await createCampaign(u);
    const { job } = await generate(u, id);
    expect(job).toMatchObject({ status: "succeeded", progress: 100, error: null });

    const secs = await currentSections(id);
    expect(Object.keys(secs).sort()).toEqual([...SECTION_ORDER].sort());
    for (const key of SECTION_ORDER) {
      expect(SECTION_SCHEMAS[key].safeParse(secs[key]!.content).success, key).toBe(true);
      expect(secs[key]).toMatchObject({ version: 1, source: "ai", approved: false });
    }
    const scripts = SECTION_SCHEMAS.scripts.parse(secs.scripts!.content);
    expect(scripts.scripts).toHaveLength(3);
    expect(scripts.alternativeHooks).toHaveLength(5);
    expect(SECTION_SCHEMAS.concepts.parse(secs.concepts!.content).concepts).toHaveLength(5);

    const c = await db.campaign.findUniqueOrThrow({ where: { id } });
    expect(c.status).toBe("generated");
  });

  it("starts one job for a double click (spec test 10)", async () => {
    const u = await brand();
    const id = await createCampaign(u);
    as(u);
    const first = await call(generateRoute.POST, { params: { id } });
    const second = await call(generateRoute.POST, { params: { id } });
    expect(second.body).toEqual({ jobId: first.body.jobId, alreadyRunning: true });
    await flushJobs();
    expect(await db.aIJob.count({ where: { campaignId: id } })).toBe(1);
  });

  it("keeps approved sections byte-identical through a full regeneration (spec test 12)", async () => {
    const u = await brand();
    const id = await createCampaign(u);
    await generate(u, id);
    as(u);
    expect((await call(section.PATCH, { method: "PATCH", params: { id, key: "strategy" }, body: { approved: true } })).status).toBe(200);
    const before = (await currentSections(id)).strategy!;

    const { job } = await generate(u, id);
    expect(job?.status).toBe("succeeded");
    const after = await currentSections(id);
    expect(after.strategy).toEqual(before);
    expect(after.concepts!.version).toBe(2);
  });

  it("fails a job stuck for over 15 minutes and lets a new one start (spec test 14)", async () => {
    const u = await brand();
    const id = await createCampaign(u);
    const stuck = await db.aIJob.create({
      data: {
        organizationId: u.orgId,
        campaignId: id,
        jobType: "generate",
        status: "running",
        inputData: {},
        outputData: {},
        createdAt: new Date(Date.now() - 20 * 60 * 1000),
      },
    });
    as(u);
    const res = await call(generateRoute.POST, { params: { id } });
    expect(res.status).toBe(200);
    expect(res.body.alreadyRunning).toBeUndefined();
    expect(res.body.jobId).not.toBe(stuck.id);
    const reaped = await db.aIJob.findUniqueOrThrow({ where: { id: stuck.id } });
    expect(reaped.status).toBe("failed");
    expect(reaped.errorMessage).toMatch(/interrupted/);
    afterQueue.length = 0;
  });

  it("refuses statuses that belong to the marketplace", async () => {
    const u = await brand();
    const id = await createCampaign(u);
    const res = await call(campaign.PATCH, { method: "PATCH", params: { id }, body: { status: "recruiting" } });
    expect(res.status).toBe(400);
    expect((await call(campaign.PATCH, { method: "PATCH", params: { id }, body: { status: "archived" } })).status).toBe(200);
  });
});
