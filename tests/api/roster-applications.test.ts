import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as appRoute from "@/app/api/applications/[id]/route";
import * as briefRoute from "@/app/api/campaigns/[id]/brief/route";
import * as shortlistRoute from "@/app/api/campaigns/[id]/models/route";
import { as, call, createCampaign, onboard, signUp } from "../harness";

let n = 0;
function makeModel() {
  const slug = `roster-app-${Date.now()}-${n++}`;
  return db.ugcModel.create({
    data: {
      slug,
      name: slug,
      isCore: true,
      status: "active",
      bio: "Test",
      ageRange: "55+",
      look: "Test",
      languages: ["English"],
      niches: [],
      platforms: [],
      tone: [],
      styles: { create: ["realistic", "anime"].map((style) => ({ style, status: "ready", previewUrl: "https://example.test/a.png", assets: [] })) },
    },
  });
}

async function setup(label: string, openTo = "ai") {
  const u = await signUp(label);
  await onboard(u);
  const id = await createCampaign(u);
  as(u);
  const brief = (action: string) => call(briefRoute.POST, { params: { id }, body: { action } });
  expect((await call(briefRoute.PUT, { method: "PUT", params: { id }, body: { price: 90, slots: 2, openTo } })).status).toBe(200);
  return {
    brief,
    shortlist: async (modelId: string, style = "realistic") =>
      expect((await call(shortlistRoute.POST, { params: { id }, body: { modelId, style } })).status).toBe(200),
    unshortlist: async (modelId: string, style = "realistic") =>
      expect((await call(shortlistRoute.DELETE, { method: "DELETE", params: { id }, body: { modelId, style } })).status).toBe(200),
    apps: (modelId: string) => db.application.findMany({ where: { modelId, brief: { campaignId: id } }, orderBy: { style: "asc" } }),
    decide: (appId: string, action: string) => call(appRoute.POST, { params: { id: appId }, body: { action } }),
  };
}

describe("roster models applying to briefs", () => {
  it("applies in every shortlisted style, and skips models paused since they were shortlisted", async () => {
    const t = await setup("roster-styles");
    const [m, paused] = [await makeModel(), await makeModel()];
    await t.shortlist(m.id);
    await t.shortlist(m.id, "anime");
    await t.shortlist(paused.id);
    await db.ugcModel.update({ where: { id: paused.id }, data: { status: "paused" } });
    expect((await t.brief("publish")).status).toBe(200);
    expect((await t.apps(m.id)).map((a) => [a.style, a.status])).toEqual([["anime", "applied"], ["realistic", "applied"]]);
    expect(await t.apps(paused.id)).toEqual([]);
  });

  it("applies right away when shortlisted on an open brief, including after a rejection", async () => {
    const t = await setup("roster-late");
    const m = await makeModel();
    await t.brief("publish");
    await t.shortlist(m.id);
    const [app] = await t.apps(m.id);
    expect(app).toMatchObject({ kind: "ai", status: "applied", amountCents: 9000 });
    expect((await t.decide(app.id, "reject")).status).toBe(200);
    await t.shortlist(m.id);
    expect((await t.apps(m.id)).map((a) => a.status)).toEqual(["applied"]);
  });

  it("withdraws a pending application when removed from the shortlist, but keeps a hire", async () => {
    const t = await setup("roster-remove");
    const m = await makeModel();
    await t.brief("publish");
    await t.shortlist(m.id);
    await t.shortlist(m.id, "anime");
    const [anime] = await t.apps(m.id);
    expect((await t.decide(anime.id, "accept")).status).toBe(200);
    await t.unshortlist(m.id);
    await t.unshortlist(m.id, "anime");
    expect((await t.apps(m.id)).map((a) => [a.style, a.status])).toEqual([["anime", "accepted"], ["realistic", "withdrawn"]]);
    await t.shortlist(m.id);
    expect((await t.apps(m.id))[1].status).toBe("applied");
  });

  it("stays out of briefs open only to human creators", async () => {
    const t = await setup("roster-human", "human");
    const m = await makeModel();
    await t.brief("publish");
    await t.shortlist(m.id);
    expect(await t.apps(m.id)).toEqual([]);
  });

  it("applies again when a closed brief reopens, except where the brand said no", async () => {
    const t = await setup("roster-reopen");
    const [m, refused] = [await makeModel(), await makeModel()];
    await t.shortlist(m.id);
    await t.shortlist(refused.id);
    await t.brief("publish");
    await t.decide((await t.apps(refused.id))[0].id, "reject");
    expect((await t.brief("close")).status).toBe(200);
    expect((await t.apps(m.id))[0].status).toBe("withdrawn");
    expect((await t.brief("publish")).status).toBe(200);
    expect((await t.apps(m.id))[0].status).toBe("applied");
    expect((await t.apps(refused.id))[0].status).toBe("rejected");
  });

  it("can't be hired once paused", async () => {
    const t = await setup("roster-paused");
    const m = await makeModel();
    await t.shortlist(m.id);
    await t.brief("publish");
    const [app] = await t.apps(m.id);
    await db.ugcModel.update({ where: { id: m.id }, data: { status: "paused" } });
    const res = await t.decide(app.id, "accept");
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("Model is paused");
  });
});
