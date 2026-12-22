import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SECTION_SCHEMAS } from "@/lib/campaign-schema";
import { currentSections } from "@/lib/sections";
import * as section from "@/app/api/campaigns/[id]/sections/[key]/route";
import * as history from "@/app/api/campaigns/[id]/sections/[key]/history/route";
import * as sectionAi from "@/app/api/campaigns/[id]/sections/[key]/ai/route";
import * as jobs from "@/app/api/jobs/[id]/route";
import { as, call, createCampaign, flushJobs, generate, onboard, signUp, type TestUser } from "../harness";

let u: TestUser;
let id: string;

beforeAll(async () => {
  u = await signUp("editor");
  await onboard(u);
  id = await createCampaign(u);
  await generate(u, id);
});

async function runAi(key: string, op: string, arg?: string) {
  as(u);
  const start = await call(sectionAi.POST, { params: { id, key }, body: { op, arg } });
  if (start.status !== 200) return { start, job: null };
  await flushJobs();
  const job = await call(jobs.GET, { method: "GET", params: { id: start.body.jobId } });
  return { start, job: job.body };
}

describe("manual edits (spec test 15)", () => {
  it("rejects an edit that breaks the schema and stores nothing", async () => {
    as(u);
    const before = (await currentSections(id)).scripts!.version;
    const res = await call(section.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { content: { scripts: "oops" } } });
    expect(res.status).toBe(400);
    expect((await currentSections(id)).scripts!.version).toBe(before);
  });

  it("stores a valid edit as the next version with source manual", async () => {
    as(u);
    const cur = (await currentSections(id)).scripts!;
    const content = SECTION_SCHEMAS.scripts.parse(cur.content);
    content.scripts[0].openingHook = "Is your serum making things worse?";
    const res = await call(section.PUT, { method: "PUT", params: { id, key: "scripts" }, body: { content } });
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(cur.version + 1);
    const now = (await currentSections(id)).scripts!;
    expect(now.source).toBe("manual");
    expect(SECTION_SCHEMAS.scripts.parse(now.content).scripts[0].openingHook).toBe("Is your serum making things worse?");
  });

  it("returns 404 for an unknown section key", async () => {
    as(u);
    expect((await call(section.PUT, { method: "PUT", params: { id, key: "nope" }, body: { content: {} } })).status).toBe(404);
  });
});

describe("approval (spec test 16)", () => {
  it("blocks regenerate and alternative on an approved section, but allows expand", async () => {
    as(u);
    await call(section.PATCH, { method: "PATCH", params: { id, key: "concepts" }, body: { approved: true } });
    for (const op of ["regenerate", "alternative"]) {
      const { start } = await runAi("concepts", op);
      expect(start.status, op).toBe(409);
    }
    const { job } = await runAi("concepts", "expand");
    expect(job?.status).toBe("succeeded");
    as(u);
    await call(section.PATCH, { method: "PATCH", params: { id, key: "concepts" }, body: { approved: false } });
  });

  it("keeps approval across a manual edit", async () => {
    as(u);
    await call(section.PATCH, { method: "PATCH", params: { id, key: "admin" }, body: { approved: true } });
    const content = (await currentSections(id)).admin!.content;
    await call(section.PUT, { method: "PUT", params: { id, key: "admin" }, body: { content } });
    expect((await currentSections(id)).admin!.approved).toBe(true);
  });
});

describe("section AI actions", () => {
  it("regenerate saves a new, different version with the op as its source", async () => {
    const before = (await currentSections(id)).strategy!;
    const { job } = await runAi("strategy", "regenerate");
    expect(job?.status).toBe("succeeded");
    const after = (await currentSections(id)).strategy!;
    expect(after.version).toBe(before.version + 1);
    expect(after.source).toBe("regenerate");
    expect(SECTION_SCHEMAS.strategy.safeParse(after.content).success).toBe(true);
  });

  it("rejects an unknown op", async () => {
    const { start } = await runAi("strategy", "delete-everything");
    expect(start.status).toBe(400);
  });

  it("tone and translate fail with a clear message on the offline provider", async () => {
    const before = (await currentSections(id)).brief!.version;
    const { job } = await runAi("brief", "translate", "French");
    expect(job?.status).toBe("failed");
    expect(job?.error).toMatch(/needs an AI model/);
    expect((await currentSections(id)).brief!.version).toBe(before);
  });

  it("refuses a second action while one is running", async () => {
    as(u);
    const first = await call(sectionAi.POST, { params: { id, key: "shotList" }, body: { op: "simplify" } });
    const second = await call(sectionAi.POST, { params: { id, key: "marketing" }, body: { op: "simplify" } });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    await flushJobs();
  });
});

describe("history (spec test 17)", () => {
  it("lists versions newest first and restores an old one as a new version", async () => {
    as(u);
    const list = await call<{ versions: { version: number; source: string; content: unknown }[] }>(history.GET, {
      method: "GET",
      params: { id, key: "scripts" },
    });
    expect(list.status).toBe(200);
    const versions = list.body.versions.map((v) => v.version);
    expect(versions).toEqual([...versions].sort((a, b) => b - a));
    expect(versions.length).toBeGreaterThanOrEqual(2);

    const v1 = list.body.versions.find((v) => v.version === 1)!;
    const res = await call(history.POST, { params: { id, key: "scripts" }, body: { version: 1 } });
    expect(res.status).toBe(200);
    const now = (await currentSections(id)).scripts!;
    expect(now.version).toBe(versions[0] + 1);
    expect(now.source).toBe("restore");
    expect(now.content).toEqual(v1.content);
  });

  it("caps the list at 30 versions", async () => {
    const content = (await currentSections(id)).quality!.content;
    await db.campaignSection.createMany({
      data: Array.from({ length: 35 }, (_, i) => ({ campaignId: id, key: "quality", version: 100 + i, content: content as object, source: "manual" })),
    });
    as(u);
    const list = await call<{ versions: unknown[] }>(history.GET, { method: "GET", params: { id, key: "quality" } });
    expect(list.body.versions).toHaveLength(30);
  });

  it("returns 404 for a version that doesn't exist", async () => {
    as(u);
    expect((await call(history.POST, { params: { id, key: "scripts" }, body: { version: 999 } })).status).toBe(404);
  });
});
