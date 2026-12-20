import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SECTION_META, SECTION_ORDER, SECTION_SCHEMAS } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import * as campaigns from "@/app/api/campaigns/route";
import * as campaign from "@/app/api/campaigns/[id]/route";
import * as generateRoute from "@/app/api/campaigns/[id]/generate/route";
import * as exportRoute from "@/app/api/campaigns/[id]/export/route";
import * as templates from "@/app/api/templates/route";
import * as billing from "@/app/api/billing/route";
import { afterQueue, as, call, createCampaign, generate, onboard, signUp } from "../harness";

describe("export (spec test 21)", () => {
  it("Markdown and JSON contain every generated section; JSON round-trips through the schemas", async () => {
    const u = await signUp("export");
    await onboard(u);
    const id = await createCampaign(u);
    await generate(u, id);
    as(u);

    const md = await call(exportRoute.GET, { method: "GET", params: { id }, query: "?format=md" });
    expect(md.status).toBe(200);
    expect(md.headers.get("content-type")).toContain("text/markdown");
    expect(md.headers.get("content-disposition")).toContain('filename="serum-launch.md"');
    for (const key of SECTION_ORDER) expect(md.text).toContain(`## ${SECTION_META[key].title}`);

    const json = await call<{ name: string; sections: Record<string, unknown> }>(exportRoute.GET, {
      method: "GET",
      params: { id },
      query: "?format=json",
    });
    expect(json.body.name).toBe("Serum launch");
    for (const key of SECTION_ORDER) expect(SECTION_SCHEMAS[key].safeParse(json.body.sections[key]).success, key).toBe(true);
  });
});

describe("templates (spec test 23)", () => {
  it("save as template then use it: new campaign with identical input and sections, source unchanged", async () => {
    const u = await signUp("template");
    await onboard(u);
    const id = await createCampaign(u);
    await generate(u, id);
    as(u);
    const sourceBefore = await currentSections(id);

    const t = await call<{ id: string }>(templates.POST, { body: { campaignId: id, name: "Serum playbook" } });
    expect(t.status).toBe(200);
    const created = await call<{ id: string }>(campaigns.POST, { body: { templateId: t.body.id } });
    expect(created.status).toBe(200);
    expect(created.body.id).not.toBe(id);

    const copy = await currentSections(created.body.id);
    for (const key of SECTION_ORDER) {
      expect(copy[key]!.content).toEqual(sourceBefore[key]!.content);
      expect(copy[key]).toMatchObject({ version: 1, source: "template" });
    }
    const src = (await call(campaign.GET, { method: "GET", params: { id } })).body;
    const dst = (await call(campaign.GET, { method: "GET", params: { id: created.body.id } })).body;
    expect({ ...dst.input, config: { ...dst.input.config, name: "" } }).toEqual({ ...src.input, config: { ...src.input.config, name: "" } });
    expect(await currentSections(id)).toEqual(sourceBefore);
  });

  it("saves a single section as a template", async () => {
    const u = await signUp("section-template");
    await onboard(u);
    const id = await createCampaign(u);
    await generate(u, id);
    as(u);
    const t = await call<{ id: string }>(templates.POST, { body: { campaignId: id, sectionKey: "scripts" } });
    const row = await db.campaignTemplate.findUniqueOrThrow({ where: { id: t.body.id } });
    expect(row.kind).toBe("section");
    expect(row.name).toBe("Serum launch: scripts");
  });

  it("enforces the plan's template cap with 402", async () => {
    const u = await signUp("template-cap");
    await onboard(u);
    const id = await createCampaign(u);
    as(u);
    // The free plan holds 2 templates.
    expect((await call(templates.POST, { body: { campaignId: id } })).status).toBe(200);
    expect((await call(templates.POST, { body: { campaignId: id } })).status).toBe(200);
    expect((await call(templates.POST, { body: { campaignId: id } })).status).toBe(402);
  });
});

describe("plan limits (spec test 24)", () => {
  it("free plan: 2 generations, then 402; one purchased credit allows exactly one more", async () => {
    const u = await signUp("limits");
    await onboard(u);
    const id = await createCampaign(u);

    for (let i = 0; i < 2; i++) expect((await generate(u, id)).job?.status).toBe("succeeded");
    as(u);
    const blocked = await call(generateRoute.POST, { params: { id } });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error).toMatch(/2 campaign generations on the Free plan/);

    expect((await call(billing.POST, { body: { addCredits: true } })).status).toBe(200);
    expect((await generate(u, id)).job?.status).toBe("succeeded");
    as(u);
    expect((await call(generateRoute.POST, { params: { id } })).status).toBe(402);
    afterQueue.length = 0;
  });

  it("upgrading the plan raises the limit", async () => {
    const u = await signUp("upgrade");
    await onboard(u);
    const id = await createCampaign(u);
    for (let i = 0; i < 2; i++) await generate(u, id);
    as(u);
    expect((await call(billing.POST, { body: { plan: "starter" } })).status).toBe(200);
    expect((await generate(u, id)).job?.status).toBe("succeeded");
  });

  it("rejects an unknown plan", async () => {
    await signUp("bad-plan");
    expect((await call(billing.POST, { body: { plan: "platinum" } })).status).toBe(400);
  });
});
