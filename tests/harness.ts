import { emptyInput, type CampaignInput } from "@/lib/campaign-schema";

/* ------------------------------------------------------------------ */
/* Request plumbing (wired up in tests/setup.ts)                       */
/* ------------------------------------------------------------------ */

export const cookieJar = new Map<string, string>();
export const afterQueue: Array<() => unknown> = [];

/** Run every queued after() callback (generation and section jobs), including ones queued while running. */
export async function flushJobs() {
  while (afterQueue.length) await afterQueue.shift()!();
}

// `never` lets any typed handler (RouteContext<"/api/...">) be passed; call() supplies the params at runtime.
type Handler = (req: Request, ctx: never) => Promise<Response> | Response;
type AnyHandler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response> | Response;

export type CallResult<T = Record<string, unknown>> = { status: number; body: T; text: string; headers: Headers };

/** Invoke a route handler the way Next.js would. */
// Responses are untyped JSON; tests read fields directly and the assertions do the checking.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call<T = Record<string, any>>(
  handler: Handler,
  opts: { method?: string; body?: unknown; params?: Record<string, string>; query?: string } = {},
): Promise<CallResult<T>> {
  const req = new Request(`http://test.local/api${opts.query ?? ""}`, {
    method: opts.method ?? "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `test-${Math.random()}` },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const res = await (handler as unknown as AnyHandler)(req, { params: Promise.resolve(opts.params ?? {}) });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, body: body as T, text, headers: res.headers };
}

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export type TestUser = { email: string; token: string; userId: string; orgId: string };

let seq = 0;

/** Sign up through the real handler and return the session it issued. Leaves that user signed in. */
export async function signUp(label = "brand"): Promise<TestUser> {
  const { POST } = await import("@/app/api/auth/signup/route");
  const { db } = await import("@/lib/db");
  cookieJar.clear();
  const email = `${label}-${Date.now()}-${seq++}@example.test`;
  const res = await call(POST, { body: { name: `Test ${label}`, email, password: "correct-horse-1", business: `${label} Co` } });
  if (res.status !== 200) throw new Error(`signup failed: ${res.status} ${res.text}`);
  const token = cookieJar.get("ugc_session");
  if (!token) throw new Error("signup set no session cookie");
  const user = await db.user.findUniqueOrThrow({ where: { email }, include: { memberships: true } });
  return { email, token, userId: user.id, orgId: user.memberships[0].organizationId };
}

/** Make `user` the signed-in user for the following calls. */
export function as(user: TestUser) {
  cookieJar.clear();
  cookieJar.set("ugc_session", user.token);
}

export function signOut() {
  cookieJar.clear();
}

export async function onboard(user: TestUser) {
  const { PUT } = await import("@/app/api/onboarding/route");
  as(user);
  const res = await call(PUT, {
    method: "PUT",
    body: {
      businessName: "Glow Labs",
      website: "https://glowlabs.example",
      industry: "Skincare",
      description: "Fragrance-free skincare for sensitive skin.",
      audience: "Women 25-40 with sensitive skin",
      platforms: ["TikTok", "Instagram Reels"],
      location: "United States",
      typicalBudget: "$5,000",
    },
  });
  if (res.status !== 200) throw new Error(`onboarding failed: ${res.text}`);
}

/* ------------------------------------------------------------------ */
/* Campaigns                                                           */
/* ------------------------------------------------------------------ */

/** A wizard input that passes missingRequired(). */
export function completeInput(overrides: (i: CampaignInput) => void = () => {}): CampaignInput {
  const i = emptyInput();
  i.objectives = ["Product reviews", "Conversion-focused content"];
  i.product = {
    ...i.product,
    name: "Calm Barrier Serum",
    description: "A fragrance-free serum that supports the skin barrier.",
    category: "Skincare",
    price: "$34",
    benefits: "Lightweight\nNo fragrance\nLayers under makeup",
    usps: "Five-ingredient formula",
    limitations: "Not a treatment for eczema or any medical condition",
  };
  i.audience = { ...i.audience, ageRange: "25-40", demographics: "Women in the US", problems: "Redness after trying new products" };
  i.config = {
    ...i.config,
    name: "Serum launch",
    budget: "$5,000",
    creatorCount: "8",
    deliverables: ["Short-form vertical video (15–30s)", "Raw footage"],
    applicationDeadline: "2027-02-01",
    submissionDeadline: "2027-03-01",
    platforms: ["TikTok", "Instagram Reels"],
    compensationType: "Fixed payment",
  };
  i.creative = { ...i.creative, styles: ["Authentic testimonial"] };
  overrides(i);
  return i;
}

/** Create a campaign as `user`, fill in the wizard, and return its id. */
export async function createCampaign(user: TestUser, input: CampaignInput = completeInput()): Promise<string> {
  const create = await import("@/app/api/campaigns/route");
  const one = await import("@/app/api/campaigns/[id]/route");
  as(user);
  const res = await call<{ id: string }>(create.POST, { body: {} });
  if (res.status !== 200) throw new Error(`create failed: ${res.text}`);
  const id = res.body.id;
  const patch = await call(one.PATCH, { method: "PATCH", params: { id }, body: { input, wizardStep: 6 } });
  if (patch.status !== 200) throw new Error(`autosave failed: ${patch.text}`);
  return id;
}

/** Start a full generation and run it to completion. Returns the job id and final job status. */
export async function generate(user: TestUser, campaignId: string) {
  const gen = await import("@/app/api/campaigns/[id]/generate/route");
  const jobs = await import("@/app/api/jobs/[id]/route");
  as(user);
  const res = await call<{ jobId: string; error?: string }>(gen.POST, { params: { id: campaignId } });
  if (res.status !== 200) return { start: res, job: null };
  await flushJobs();
  const job = await call<{ status: string; error: string | null; progress: number }>(jobs.GET, {
    method: "GET",
    params: { id: res.body.jobId },
  });
  return { start: res, job: job.body };
}
