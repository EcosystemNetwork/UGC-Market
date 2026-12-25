// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { pageUrl, toProduct } from "../../convex/firecrawl";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
const setup = () => convexTest(schema, modules);
const brand = (t: ReturnType<typeof setup>, orgId: string, canEdit = true) => t.withIdentity({ subject: `user-${orgId}`, orgId, canEdit });
const server = (t: ReturnType<typeof setup>) => t.withIdentity({ subject: "server", service: true });

const job = {
  jobId: "j1",
  orgId: "a",
  campaignId: "c1",
  title: "Serum launch",
  jobType: "video",
  status: "running" as const,
  stage: "clips",
  stageLabel: "Generating video clips",
  progress: 40,
  error: null,
  provider: "hedra:veo-31",
};

describe("live jobs", () => {
  it("are visible to their own organization only", async () => {
    const t = setup();
    await server(t).mutation(api.jobs.publish, job);
    expect(await brand(t, "a").query(api.jobs.get, { jobId: "j1" })).toMatchObject({ id: "j1", progress: 40, status: "running" });
    expect(await brand(t, "a").query(api.jobs.active)).toHaveLength(1);
    expect(await brand(t, "b").query(api.jobs.get, { jobId: "j1" })).toBeNull();
    expect(await brand(t, "b").query(api.jobs.active)).toEqual([]);
    expect(await t.query(api.jobs.get, { jobId: "j1" })).toBeNull();
    expect(await t.query(api.jobs.active)).toEqual([]);
  });

  it("can only be written by the app's server", async () => {
    const t = setup();
    await expect(t.mutation(api.jobs.publish, job)).rejects.toThrow("Not allowed");
    await expect(brand(t, "a").mutation(api.jobs.publish, job)).rejects.toThrow("Not allowed");
    await expect(brand(t, "a").mutation(api.inbox.publish, { userId: "user-a", unread: 9 })).rejects.toThrow("Not allowed");
  });

  it("never go backwards when an update arrives late", async () => {
    const t = setup();
    const send = (over: object) => server(t).mutation(api.jobs.publish, { ...job, ...over });
    const now = () => brand(t, "a").query(api.jobs.get, { jobId: "j1" });
    await send({ progress: 60 });
    await send({ progress: 50 });
    expect((await now())!.progress).toBe(60);
    await send({ status: "failed", error: "Out of credit" });
    await send({ progress: 90 });
    expect(await now()).toMatchObject({ status: "failed", error: "Out of credit" });
    expect(await brand(t, "a").query(api.jobs.active)).toEqual([]);
  });

  it("are pruned a day after their last update", async () => {
    vi.useFakeTimers();
    const t = setup();
    await server(t).mutation(api.jobs.publish, job);
    await t.mutation(internal.jobs.prune);
    expect(await brand(t, "a").query(api.jobs.active)).toHaveLength(1);
    vi.advanceTimersByTime(25 * 60 * 60 * 1000);
    await t.mutation(internal.jobs.prune);
    expect(await brand(t, "a").query(api.jobs.active)).toEqual([]);
    vi.useRealTimers();
  });
});

it("each user sees their own unread count", async () => {
  const t = setup();
  await server(t).mutation(api.inbox.publish, { userId: "user-a", unread: 2 });
  await server(t).mutation(api.inbox.publish, { userId: "user-a", unread: 3 });
  expect(await brand(t, "a").query(api.inbox.unread)).toBe(3);
  expect(await brand(t, "b").query(api.inbox.unread)).toBeNull();
});

const scrape = {
  json: { name: "Calm Serum", category: "Skincare", price: "$30", description: "A light serum for sensitive skin.", benefits: ["No fragrance", "No fragrance", "Light"], differentiators: ["Five ingredients"], limitations: [] },
  product: { title: "Calm Serum 30ml", variants: [{ price: { amount: 34, currency: "USD", formatted: "$34.00" }, images: [{ url: "https://cdn.shop/a.jpg" }, { url: "javascript:alert(1)" }] }] },
};

describe("product import", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const start = (t: ReturnType<typeof setup>, url = "shop.example/serum") => brand(t, "a").mutation(api.productImports.start, { campaignId: "c1", url });

  it("reads the page through Firecrawl and shares the result inside the organization", async () => {
    const f = vi.fn(async () => Response.json({ success: true, data: scrape }));
    vi.stubGlobal("fetch", f);
    const t = setup();
    const id = await start(t);
    expect(await brand(t, "a").query(api.productImports.get, { id })).toMatchObject({ status: "reading", product: null });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await brand(t, "a").query(api.productImports.get, { id })).toMatchObject({
      status: "done",
      product: { name: "Calm Serum", price: "$34.00", benefits: "No fragrance\nLight", images: "https://cdn.shop/a.jpg" },
    });
    expect(await brand(t, "b").query(api.productImports.get, { id })).toBeNull();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.firecrawl.dev/v2/scrape");
    expect(init.headers).toMatchObject({ Authorization: "Bearer fc-test" });
    expect(JSON.parse(init.body as string).url).toBe("https://shop.example/serum");
  });

  it("explains failures", async () => {
    const t = setup();
    const outcome = async (reply: () => Promise<Response>) => {
      vi.stubGlobal("fetch", reply);
      const id = await start(t);
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      return (await brand(t, "a").query(api.productImports.get, { id }))!.error;
    };
    expect(await outcome(async () => new Response("{}", { status: 402 }))).toMatch(/out of credits/);
    expect(await outcome(async () => { throw new Error("network"); })).toMatch(/Couldn't read that page/);
    expect(await outcome(async () => Response.json({ data: { json: { name: "" } } }))).toMatch(/single product/);
    vi.stubEnv("FIRECRAWL_API_KEY", "");
    expect(await outcome(async () => Response.json({}))).toMatch(/FIRECRAWL_API_KEY/);
  });

  it("refuses strangers, viewers, bad links and floods", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ data: scrape }));
    const t = setup();
    const args = { campaignId: "c1", url: "https://shop.example/x" };
    await expect(t.mutation(api.productImports.start, args)).rejects.toThrow(/Sign in/);
    await expect(brand(t, "a", false).mutation(api.productImports.start, args)).rejects.toThrow(/role/);
    await expect(start(t, "http://localhost:3000/x")).rejects.toThrow(/web address/);
    for (let i = 0; i < 20; i++) await start(t);
    await expect(start(t)).rejects.toThrow(/one hour/);
    await expect(brand(t, "b").mutation(api.productImports.start, args)).resolves.toBeTruthy();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });
});

it("accepts only public web addresses", () => {
  expect(pageUrl(" shop.example/p?x=1 ")).toBe("https://shop.example/p?x=1");
  for (const bad of ["", "localhost", "http://127.0.0.1/x", "http://[::1]/", "file:///etc/passwd", "javascript:alert(1)", "https://user:pw@shop.example", "not a url"]) expect(pageUrl(bad)).toBeNull();
});

it("survives malformed scrapes and caps long text", () => {
  for (const bad of [null, "x", {}, { json: [] }, { product: { variants: "no" } }]) expect(toProduct(bad)).toBeNull();
  expect(toProduct({ product: { title: "T".repeat(500), description: "d" } })!.name).toHaveLength(120);
});
