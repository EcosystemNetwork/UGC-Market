import { describe, expect, it, beforeAll } from "vitest";
import { db } from "@/lib/db";
import * as signup from "@/app/api/auth/signup/route";
import * as signin from "@/app/api/auth/signin/route";
import * as signout from "@/app/api/auth/signout/route";
import * as campaigns from "@/app/api/campaigns/route";
import * as campaign from "@/app/api/campaigns/[id]/route";
import * as generateRoute from "@/app/api/campaigns/[id]/generate/route";
import * as section from "@/app/api/campaigns/[id]/sections/[key]/route";
import * as history from "@/app/api/campaigns/[id]/sections/[key]/history/route";
import * as sectionAi from "@/app/api/campaigns/[id]/sections/[key]/ai/route";
import * as exportRoute from "@/app/api/campaigns/[id]/export/route";
import * as templates from "@/app/api/templates/route";
import * as template from "@/app/api/templates/[id]/route";
import * as jobs from "@/app/api/jobs/[id]/route";
import * as billing from "@/app/api/billing/route";
import * as onboarding from "@/app/api/onboarding/route";
import { as, call, cookieJar, createCampaign, generate, onboard, signOut, signUp, type TestUser } from "../harness";

describe("sign-up and sign-in (spec test 1)", () => {
  it("creates the user, an organization, an owner membership and a free subscription", async () => {
    const u = await signUp("owner");
    const user = await db.user.findUniqueOrThrow({ where: { id: u.userId }, include: { memberships: true } });
    expect(user.passwordHash).not.toContain("correct-horse");
    expect(user.memberships).toHaveLength(1);
    expect(user.memberships[0].permissions).toBe("owner");
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: u.orgId } });
    expect(sub.plan).toBe("free");
  });

  it("signs out to the site's own home page, whatever address the server is bound to", async () => {
    as(await signUp("leaver"));
    const res = await call(signout.POST);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/");
    expect(cookieJar.size).toBe(0);
  });

  it("sends new accounts to onboarding", async () => {
    signOut();
    const res = await call(signup.POST, {
      body: { name: "A", email: `next-${Date.now()}@example.test`, password: "correct-horse-1", business: "A Co" },
    });
    expect(res.body).toEqual({ ok: true, next: "/onboarding" });
  });

  it("rejects a duplicate email with 409 and a short password with 400", async () => {
    const u = await signUp("dupe");
    const dupe = await call(signup.POST, { body: { name: "B", email: u.email.toUpperCase(), password: "correct-horse-1", business: "B" } });
    expect(dupe.status).toBe(409);
    const short = await call(signup.POST, { body: { name: "B", email: `s-${Date.now()}@example.test`, password: "short", business: "B" } });
    expect(short.status).toBe(400);
  });

  it("signs in with the right password only", async () => {
    const u = await signUp("signin");
    signOut();
    expect((await call(signin.POST, { body: { email: u.email, password: "wrong-password" } })).status).toBe(401);
    expect(cookieJar.size).toBe(0);
    const ok = await call(signin.POST, { body: { email: u.email, password: "correct-horse-1" } });
    expect(ok.status).toBe(200);
    expect(cookieJar.get("ugc_session")).toBeTruthy();
  });

  it("rejects a tampered session cookie", async () => {
    const u = await signUp("tamper");
    cookieJar.set("ugc_session", u.token.slice(0, -4) + "AAAA");
    expect((await call(campaigns.POST, { body: {} })).status).toBe(401);
  });

  it("returns 401 on API routes without a session", async () => {
    signOut();
    expect((await call(campaigns.POST, { body: {} })).status).toBe(401);
    expect((await call(onboarding.PUT, { method: "PUT", body: {} })).status).toBe(401);
  });
});

describe("tenant isolation (spec test 4)", () => {
  let a: TestUser;
  let b: TestUser;
  let campaignId: string;
  let jobId: string;
  let templateId: string;

  beforeAll(async () => {
    a = await signUp("tenant-a");
    await onboard(a);
    campaignId = await createCampaign(a);
    const g = await generate(a, campaignId);
    jobId = g.start.body.jobId;
    as(a);
    templateId = (await call<{ id: string }>(templates.POST, { body: { campaignId } })).body.id;
    b = await signUp("tenant-b");
  });

  const p = () => ({ id: campaignId, key: "strategy" });

  it.each([
    ["GET campaign", () => call(campaign.GET, { method: "GET", params: p() })],
    ["PATCH campaign", () => call(campaign.PATCH, { method: "PATCH", params: p(), body: { status: "archived" } })],
    ["DELETE campaign", () => call(campaign.DELETE, { method: "DELETE", params: p() })],
    ["generate", () => call(generateRoute.POST, { params: p() })],
    ["edit section", () => call(section.PUT, { method: "PUT", params: p(), body: { content: {} } })],
    ["approve section", () => call(section.PATCH, { method: "PATCH", params: p(), body: { approved: true } })],
    ["section history", () => call(history.GET, { method: "GET", params: p() })],
    ["restore version", () => call(history.POST, { params: p(), body: { version: 1 } })],
    ["section AI action", () => call(sectionAi.POST, { params: p(), body: { op: "expand" } })],
    ["export", () => call(exportRoute.GET, { method: "GET", params: p() })],
    ["job status", () => call(jobs.GET, { method: "GET", params: { id: jobId } })],
    ["save template", () => call(templates.POST, { body: { campaignId } })],
    ["delete template", () => call(template.DELETE, { method: "DELETE", params: { id: templateId } })],
    ["duplicate campaign", () => call(campaigns.POST, { body: { duplicateOf: campaignId } })],
    ["create from template", () => call(campaigns.POST, { body: { templateId } })],
  ])("another org gets 404: %s", async (_name, run) => {
    as(b);
    const res = await run();
    expect(res.status).toBe(404);
  });

  it("left org A's data untouched", async () => {
    const c = await db.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect(c.status).toBe("generated");
    expect(await db.campaignTemplate.count({ where: { id: templateId } })).toBe(1);
  });
});

describe("viewer role (spec test 25)", () => {
  it("can read but gets 403 on every write route", async () => {
    const owner = await signUp("viewer-owner");
    await onboard(owner);
    const campaignId = await createCampaign(owner);
    await generate(owner, campaignId);

    const viewer = await signUp("viewer");
    await db.organizationMember.deleteMany({ where: { userId: viewer.userId } });
    await db.organizationMember.create({ data: { organizationId: owner.orgId, userId: viewer.userId, permissions: "viewer" } });
    as(viewer);

    const p = { id: campaignId, key: "strategy" };
    expect((await call(campaign.GET, { method: "GET", params: p })).status).toBe(200);
    expect((await call(exportRoute.GET, { method: "GET", params: p })).status).toBe(200);

    const writes = [
      call(campaigns.POST, { body: {} }),
      call(campaign.PATCH, { method: "PATCH", params: p, body: { status: "archived" } }),
      call(campaign.DELETE, { method: "DELETE", params: p }),
      call(generateRoute.POST, { params: p }),
      call(section.PUT, { method: "PUT", params: p, body: { content: {} } }),
      call(section.PATCH, { method: "PATCH", params: p, body: { approved: true } }),
      call(history.POST, { params: p, body: { version: 1 } }),
      call(sectionAi.POST, { params: p, body: { op: "expand" } }),
      call(templates.POST, { body: { campaignId } }),
      call(onboarding.PUT, { method: "PUT", body: {} }),
      call(billing.POST, { body: { plan: "agency" } }),
    ];
    for (const res of await Promise.all(writes)) expect(res.status).toBe(403);
  });
});
