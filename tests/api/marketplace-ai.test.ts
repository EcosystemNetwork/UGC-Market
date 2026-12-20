import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as briefRoute from "@/app/api/campaigns/[id]/brief/route";
import * as appRoute from "@/app/api/applications/[id]/route";
import { brandBriefView } from "@/lib/marketplace/views";
import { getUsage } from "@/lib/plans";
import { as, call, createCampaign, flushJobs, generate, onboard, signUp } from "../harness";

// No network: "downloading" an image renders a test pattern instead.
vi.mock("@/lib/video/fetch", () => ({
  firstUrl: (s: string) => s.split(/\s+/).find((x) => x.startsWith("https://")) ?? null,
  downloadImage: async (_url: string, dest: string) => {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=1024x1024", "-frames:v", "1", "-f", "image2", "-c:v", "mjpeg", dest]);
    return true;
  },
}));
vi.mock("@/lib/voice/elevenlabs", () => ({ getVoiceEngine: () => null }));

const storage = mkdtempSync(path.join(os.tmpdir(), "ugc-mkt-ai-test-"));
beforeAll(() => {
  process.env.VIDEO_STORAGE_DIR = storage;
  process.env.VIDEO_PROVIDER = "mock";
});
afterAll(() => rmSync(storage, { recursive: true, force: true }));

describe("paid AI roster hire", () => {
  it("renders through the video pipeline, arrives as a submission, and releases as platform revenue without using the plan's video quota", async () => {
    const u = await signUp("mkt-ai");
    await onboard(u);
    const campaignId = await createCampaign(u);
    await generate(u, campaignId);
    const model = await db.ugcModel.create({
      data: {
        slug: `mkt-ai-${Date.now()}`,
        name: "Nova (AI)",
        isCore: true,
        status: "active",
        bio: "Test",
        ageRange: "25-34",
        look: "short dark hair",
        languages: ["en"],
        niches: ["skincare"],
        platforms: ["TikTok"],
        tone: [],
        styles: { create: [{ style: "realistic", status: "ready", previewUrl: "https://example.com/n.jpg", assets: [] }] },
      },
    });
    // Shortlisted models apply first when the brief opens.
    await db.campaignModel.create({ data: { campaignId, modelId: model.id, style: "realistic", source: "brand_pick", status: "booked" } });

    as(u);
    expect((await call(briefRoute.PUT, { method: "PUT", params: { id: campaignId }, body: { price: 90, slots: 1, openTo: "ai" } })).status).toBe(200);
    expect((await call(briefRoute.POST, { params: { id: campaignId }, body: { action: "publish" } })).status).toBe(200);
    const app = await db.application.findFirstOrThrow({ where: { modelId: model.id, brief: { campaignId } } });
    expect(app.kind).toBe("ai");

    const post = (body: Record<string, unknown>) => call(appRoute.POST, { params: { id: app.id }, body });
    expect((await post({ action: "produce", scriptIndex: 0 })).status).toBe(404); // not hired yet
    await post({ action: "accept" });
    expect((await post({ action: "produce", scriptIndex: 0 })).status).toBe(409); // not paid yet
    await post({ action: "fund" });

    const before = (await getUsage(u.orgId)).videos;
    const started = await post({ action: "produce", scriptIndex: 0 });
    expect(started.status, started.text).toBe(200);
    await flushJobs();
    const job = await db.aIJob.findUniqueOrThrow({ where: { id: started.body.jobId } });
    expect(job.errorMessage).toBeNull();
    expect(job.status).toBe("succeeded");
    expect((await getUsage(u.orgId)).videos).toBe(before); // paid hires don't count against the plan

    const brief = await brandBriefView(app.briefId);
    const view = brief.applications.find((a) => a.id === app.id)!;
    expect(view.hireStatus).toBe("submitted");
    expect(view.submissions[0].videoUrl).toBe(`/api/videos/${job.id}`);

    const approved = await post({ action: "approve" });
    expect(approved.body.hireStatus).toBe("released");
    const ledger = await db.ledgerEntry.findMany({ where: { applicationId: app.id } });
    expect(ledger.map((l) => l.kind).sort()).toEqual(["charge", "platform_revenue"]);
    expect(ledger.find((l) => l.kind === "platform_revenue")!.amountCents).toBe(9_000 + app.feeCents);
  });
});
