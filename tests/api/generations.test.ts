import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as list from "@/app/api/generations/route";
import * as item from "@/app/api/generations/[id]/route";
import * as sectionAi from "@/app/api/campaigns/[id]/sections/[key]/ai/route";
import { as, call, createCampaign, flushJobs, generate, onboard, signUp, type TestUser } from "../harness";

let u: TestUser;
let campaignId: string;

beforeAll(async () => {
  u = await signUp("library");
  await onboard(u);
  campaignId = await createCampaign(u);
  await generate(u, campaignId);
  as(u);
  await call(sectionAi.POST, { params: { id: campaignId, key: "scripts" }, body: { op: "simplify" } });
  await flushJobs();
});

describe("generations library", () => {
  it("records each campaign run and section rewrite for the user who asked", async () => {
    as(u);
    const res = await call(list.GET, { method: "GET" });
    expect(res.status).toBe(200);
    const gens: Array<Record<string, any>> = res.body.generations; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(gens.map((g) => g.kind)).toEqual(["section", "campaign"]);
    expect(gens.every((g) => g.status === "succeeded" && g.campaignId === campaignId)).toBe(true);

    const [section, run] = gens;
    expect(section.title).toBe("Scripts: Simplified");
    expect(section.output.key).toBe("scripts");
    expect(section.output.content.scripts.length).toBeGreaterThan(0);
    expect(Object.keys(run.output.sections).length).toBeGreaterThan(5);
  });

  it("keeps the snapshot after the campaign changes", async () => {
    const g = await db.generation.findFirstOrThrow({ where: { userId: u.userId, kind: "section" } });
    const before = JSON.stringify(g.output);
    as(u);
    await call(sectionAi.POST, { params: { id: campaignId, key: "scripts" }, body: { op: "expand" } });
    await flushJobs();
    expect(JSON.stringify((await db.generation.findUniqueOrThrow({ where: { id: g.id } })).output)).toBe(before);
  });

  it("filters by kind and favorite, and searches titles", async () => {
    as(u);
    expect((await call(list.GET, { method: "GET", query: "?kind=campaign" })).body.generations).toHaveLength(1);
    expect((await call(list.GET, { method: "GET", query: "?q=Expanded" })).body.generations).toHaveLength(1);
    expect((await call(list.GET, { method: "GET", query: "?q=eXPANDED" })).body.generations).toHaveLength(1);
    const g = await db.generation.findFirstOrThrow({ where: { userId: u.userId, kind: "campaign" } });
    const fav = await call(item.PATCH, { method: "PATCH", params: { id: g.id }, body: { favorite: true, title: "Launch v1" } });
    expect(fav.status).toBe(200);
    const favs = (await call(list.GET, { method: "GET", query: "?favorite=1" })).body.generations;
    expect(favs.map((x: { title: string }) => x.title)).toEqual(["Launch v1"]);
  });

  it("pages with a cursor", async () => {
    as(u);
    const p1 = await call(list.GET, { method: "GET", query: "?limit=2" });
    expect(p1.body.generations).toHaveLength(2);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await call(list.GET, { method: "GET", query: `?limit=2&cursor=${p1.body.nextCursor}` });
    expect(p2.body.generations).toHaveLength(1);
    expect(p2.body.nextCursor).toBeNull();
  });

  it("hides another user's generations, even in lookups by id", async () => {
    const other = await signUp("library-other");
    const mine = await db.generation.findFirstOrThrow({ where: { userId: u.userId } });
    as(other);
    expect((await call(list.GET, { method: "GET" })).body.generations).toHaveLength(0);
    expect((await call(item.GET, { method: "GET", params: { id: mine.id } })).status).toBe(404);
    expect((await call(item.DELETE, { method: "DELETE", params: { id: mine.id } })).status).toBe(404);
  });

  it("removes from the library without touching the campaign", async () => {
    as(u);
    const g = await db.generation.findFirstOrThrow({ where: { userId: u.userId, kind: "campaign" } });
    const sections = await db.campaignSection.count({ where: { campaignId } });
    expect((await call(item.DELETE, { method: "DELETE", params: { id: g.id } })).status).toBe(200);
    expect((await call(item.GET, { method: "GET", params: { id: g.id } })).status).toBe(404);
    expect((await call(list.GET, { method: "GET", query: "?kind=campaign" })).body.generations).toHaveLength(0);
    expect(await db.campaignSection.count({ where: { campaignId } })).toBe(sections);
  });
});
