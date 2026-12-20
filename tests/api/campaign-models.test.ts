import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as shortlistRoute from "@/app/api/campaigns/[id]/models/route";
import { as, call, createCampaign, onboard, signUp } from "../harness";

async function makeModel(over: { status?: string; origin?: string; ownerOrgId?: string | null; isCore?: boolean } = {}) {
  const slug = `t-${Math.random().toString(36).slice(2)}`;
  return db.ugcModel.create({
    data: {
      slug,
      name: `Model ${slug}`,
      isCore: over.isCore ?? true,
      ownerOrgId: over.ownerOrgId ?? null,
      origin: over.origin ?? "synthetic",
      status: over.status ?? "active",
      bio: "Test model",
      ageRange: "25-34",
      look: "Test",
      languages: ["English"],
      niches: ["skincare"],
      platforms: ["TikTok"],
      tone: ["Lifestyle"],
      styles: {
        create: [
          { style: "realistic", status: "ready", previewUrl: "https://example.test/r.png", assets: [] },
          { style: "anime", status: "pending", assets: [] },
        ],
      },
    },
  });
}

describe("campaign model shortlist", () => {
  it("adds, lists and removes a model in a ready style", async () => {
    const u = await signUp("shortlist");
    await onboard(u);
    const id = await createCampaign(u);
    const m = await makeModel();
    as(u);

    const add = await call(shortlistRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic", source: "ai_recommended", reason: "Niche fit" } });
    expect(add.status).toBe(200);
    // Adding again is idempotent.
    expect((await call(shortlistRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic" } })).status).toBe(200);

    const list = await call(shortlistRoute.GET, { method: "GET", params: { id } });
    expect(list.body.shortlist).toEqual([{ modelId: m.id, name: m.name, style: "realistic", source: "ai_recommended", status: "booked" }]);

    const del = await call(shortlistRoute.DELETE, { method: "DELETE", params: { id }, body: { modelId: m.id, style: "realistic" } });
    expect(del.status).toBe(200);
    expect((await call(shortlistRoute.GET, { method: "GET", params: { id } })).body.shortlist).toEqual([]);
    expect((await call(shortlistRoute.DELETE, { method: "DELETE", params: { id }, body: { modelId: m.id, style: "realistic" } })).status).toBe(404);
  });

  it("rejects styles that aren't ready, inactive models, real people without consent, and other orgs' models", async () => {
    const u = await signUp("shortlist-reject");
    await onboard(u);
    const other = await signUp("shortlist-other");
    await onboard(other);
    const id = await createCampaign(u);
    const ok = await makeModel();
    const paused = await makeModel({ status: "paused" });
    const person = await makeModel({ origin: "real_person" });
    const foreign = await makeModel({ isCore: false, ownerOrgId: other.orgId });
    as(u);

    const post = (modelId: string, style: string, source?: string) => call(shortlistRoute.POST, { params: { id }, body: { modelId, style, source } });
    const notReady = await post(ok.id, "anime");
    expect(notReady.status).toBe(400);
    expect(notReady.body.error).toContain("Anime style is not ready");
    expect((await post(ok.id, "watercolor")).status).toBe(400);
    expect((await post(paused.id, "realistic")).body.error).toContain("Model is paused");
    expect((await post(person.id, "realistic")).body.error).toContain("consent");
    expect((await post(foreign.id, "realistic")).body.error).toBe("That model isn't available.");
    expect((await post(ok.id, "realistic", "applied")).status).toBe(400);
  });

  it("doesn't expose another organization's campaign", async () => {
    const owner = await signUp("shortlist-owner");
    await onboard(owner);
    const id = await createCampaign(owner);
    const stranger = await signUp("shortlist-stranger");
    await onboard(stranger);
    const m = await makeModel();
    as(stranger);
    expect((await call(shortlistRoute.GET, { method: "GET", params: { id } })).status).toBe(404);
    expect((await call(shortlistRoute.POST, { params: { id }, body: { modelId: m.id, style: "realistic" } })).status).toBe(404);
  });
});
