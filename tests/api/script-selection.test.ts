import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ScriptsSchema, SCRIPT_DERIVED, SECTION_SCHEMAS } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import { currentScript, staleSections } from "@/lib/selections";
import * as campaigns from "@/app/api/campaigns/route";
import * as section from "@/app/api/campaigns/[id]/sections/[key]/route";
import * as history from "@/app/api/campaigns/[id]/sections/[key]/history/route";
import * as sectionAi from "@/app/api/campaigns/[id]/sections/[key]/ai/route";
import * as selection from "@/app/api/campaigns/[id]/selections/[key]/route";
import * as rebuildRoute from "@/app/api/campaigns/[id]/rebuild/route";
import * as jobs from "@/app/api/jobs/[id]/route";
import { as, call, createCampaign, flushJobs, generate, onboard, signUp, type TestUser } from "../harness";

async function generated() {
  const u = await signUp("pick");
  await onboard(u);
  const id = await createCampaign(u);
  await generate(u, id);
  as(u);
  return { u, id };
}
const scriptsOf = async (id: string) => ScriptsSchema.parse((await currentSections(id)).scripts!.content).scripts;
const briefOf = async (id: string) => SECTION_SCHEMAS.brief.parse((await currentSections(id)).brief!.content);
const select = async (id: string, itemIndex: unknown, version?: number) =>
  call(selection.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { itemIndex, version: version ?? (await currentSections(id)).scripts!.version } });
const stale = async (id: string) => {
  const s = await currentSections(id);
  return staleSections(s, await currentScript(id, s));
};
async function rebuild(id: string, keys: string[] = SCRIPT_DERIVED) {
  const start = await call(rebuildRoute.POST, { params: { id }, body: { keys } });
  await flushJobs();
  return start;
}
const approve = (id: string, key: string, approved = true) => call(section.PATCH, { method: "PATCH", params: { id, key }, body: { approved } });

describe("selecting a script (spec test 18)", () => {
  it("builds the brief from the first script until one is picked", async () => {
    const { id } = await generated();
    const [first, second] = await scriptsOf(id);
    const brief = JSON.stringify(await briefOf(id));
    expect(brief).toContain(JSON.stringify(first.openingHook).slice(1, -1));
    expect(brief).not.toContain(JSON.stringify(second.openingHook).slice(1, -1));
    expect(await stale(id)).toEqual([]);
  });

  it("marks shot list, deliverables and brief stale; a rebuild writes them from the picked script", async () => {
    const { u, id } = await generated();
    const [first, second] = await scriptsOf(id);
    const res = await select(id, 1);
    expect(res.body).toEqual({ ok: true, stale: ["shotList", "deliverables", "brief"] });

    const before = await currentSections(id);
    const start = await rebuild(id);
    expect(start.status).toBe(200);
    const job = await call(jobs.GET, { method: "GET", params: { id: start.body.jobId } });
    expect(job.body).toMatchObject({ status: "succeeded", jobType: "rebuild" });

    const talking = (await briefOf(id)).mandatoryTalkingPoints.join("\n");
    expect(talking).toContain(second.openingHook);
    expect(talking).not.toContain(first.openingHook);
    const after = await currentSections(id);
    for (const k of SCRIPT_DERIVED) expect(after[k]).toMatchObject({ version: before[k]!.version + 1, source: "rebuild" });
    expect(after.marketing).toEqual(before.marketing);
    expect(await stale(id)).toEqual([]);
    const row = await db.generation.findFirstOrThrow({ where: { userId: u.userId, jobId: start.body.jobId } });
    expect(Object.keys((row.output as { sections: object }).sections).sort()).toEqual([...SCRIPT_DERIVED].sort());
  });

  it("going back to the original script clears the stale marks without a rebuild", async () => {
    const { id } = await generated();
    await select(id, 2);
    expect(await stale(id)).toHaveLength(3);
    expect((await select(id, 0)).body.stale).toEqual([]);
  });

  it("follows the picked script when an edit reorders the list, and goes stale when its text changes", async () => {
    const { id } = await generated();
    await select(id, 1);
    await rebuild(id);
    const content = ScriptsSchema.parse((await currentSections(id)).scripts!.content);
    const picked = content.scripts[1].title;
    content.scripts.reverse();
    content.scripts.unshift({ ...content.scripts[0], title: "New first script" });
    await call(section.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { content } });
    const s = await currentSections(id);
    expect((await currentScript(id, s))!.script.title).toBe(picked);
    expect(await stale(id)).toEqual([]);

    content.scripts.find((x) => x.title === picked)!.openingHook = "A different hook";
    await call(section.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { content } });
    expect(await stale(id)).toHaveLength(3);
  });

  it("an edited brief still counts as built from its script; a restored one keeps its own origin", async () => {
    const { id } = await generated();
    await select(id, 1);
    await rebuild(id);
    const content = await briefOf(id);
    content.campaignDescription = "Edited by hand";
    await call(section.PUT, { method: "PUT", params: { id, key: "brief" }, body: { content } });
    expect(await stale(id)).toEqual([]);
    await call(history.POST, { params: { id, key: "brief" }, body: { version: 1 } });
    expect(await stale(id)).toEqual(["brief"]);
  });

  it("regenerating one stale section uses the picked script; simplifying doesn't hide that it's stale", async () => {
    const { id } = await generated();
    const hook = (await scriptsOf(id))[1].openingHook;
    await select(id, 1);
    const op = async (o: string) => {
      expect((await call(sectionAi.POST, { params: { id, key: "brief" }, body: { op: o } })).status).toBe(200);
      await flushJobs();
    };
    await op("simplify");
    expect(await stale(id)).toContain("brief");
    await op("regenerate");
    expect(await stale(id)).toEqual(["shotList", "deliverables"]);
    expect((await briefOf(id)).mandatoryTalkingPoints.join("\n")).toContain(hook);
  });

  it("a full regeneration starts again from the first new script, unless scripts are approved", async () => {
    const { u, id } = await generated();
    await select(id, 1);
    await approve(id, "scripts");
    await generate(u, id);
    let s = await currentSections(id);
    expect((await currentScript(id, s))!.index).toBe(1);
    expect(await stale(id)).toEqual([]);

    await approve(id, "scripts", false);
    await db.subscription.update({ where: { organizationId: u.orgId }, data: { plan: "starter" } });
    await generate(u, id);
    s = await currentSections(id);
    expect(await currentScript(id, s)).toMatchObject({ index: 0, explicit: false });
    expect(await stale(id)).toEqual([]);
  });

  it("campaigns generated before this existed go stale only once a script is picked", async () => {
    const { id } = await generated();
    await db.$executeRaw`UPDATE "CampaignSection" SET "generatedFrom" = NULL WHERE "campaignId" = ${id}`;
    expect(await stale(id)).toEqual([]);
    await select(id, 0);
    expect(await stale(id)).toHaveLength(3);
  });

  it("duplicates and templates keep the pick", async () => {
    const { id } = await generated();
    await select(id, 1);
    await rebuild(id);
    const copy = await call<{ id: string }>(campaigns.POST, { body: { duplicateOf: id } });
    const s = await currentSections(copy.body.id);
    expect(await currentScript(copy.body.id, s)).toMatchObject({ index: 1, explicit: true });
    expect(await stale(copy.body.id)).toEqual([]);
  });
});

describe("refusals", () => {
  it("rejects bad picks", async () => {
    const { id } = await generated();
    for (const i of [-1, 3, 0.5, "0", undefined]) expect((await select(id, i)).status, String(i)).toBe(400);
    expect((await select(id, 1, 99)).status).toBe(409);
    expect((await call(selection.PUT, { method: "PUT", params: { id, key: "brief" }, body: { itemIndex: 0, version: 1 } })).status).toBe(400);
  });

  it("rejects bad rebuilds: nothing to do, other sections, approved ones, or a job already running", async () => {
    const { id } = await generated();
    expect((await rebuild(id, [])).status).toBe(400);
    expect((await rebuild(id, ["brief", "strategy"])).status).toBe(400);
    await approve(id, "brief");
    const locked = await rebuild(id);
    expect(locked.status).toBe(409);
    expect(locked.body.error).toContain("Creator brief");

    const first = await call(rebuildRoute.POST, { params: { id }, body: { keys: ["shotList"] } });
    expect(first.status).toBe(200);
    expect((await call(rebuildRoute.POST, { params: { id }, body: { keys: ["shotList"] } })).status).toBe(409);
    expect((await select(id, 1)).status).toBe(409);
    await flushJobs();
  });

  it("is closed to other organizations and viewers", async () => {
    const { u, id } = await generated();
    const calls = () => [
      call(selection.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { itemIndex: 1, version: 1 } }),
      call(rebuildRoute.POST, { params: { id }, body: { keys: ["brief"] } }),
    ];
    const other: TestUser = await signUp("pick-other");
    as(other);
    for (const r of await Promise.all(calls())) expect(r.status).toBe(404);
    await db.organizationMember.deleteMany({ where: { userId: other.userId } });
    await db.organizationMember.create({ data: { organizationId: u.orgId, userId: other.userId, permissions: "viewer" } });
    for (const r of await Promise.all(calls())) expect(r.status).toBe(403);
  });

  it("counts a rebuild as one AI action and stops at the plan limit", async () => {
    const { u, id } = await generated();
    await db.aIJob.createMany({
      data: Array.from({ length: 19 }, () => ({ organizationId: u.orgId, campaignId: id, jobType: "section", status: "succeeded", inputData: {}, outputData: {} })),
    });
    expect((await rebuild(id)).status).toBe(200); // the free plan's 20th
    expect((await rebuild(id)).status).toBe(402);
  });
});
