import { afterEach, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, jwtVerify } from "jose";
import { setLiveJobs, waitForJob, type JobState } from "@/components/api";
import { convexUrl, memberToken, serviceToken } from "@/lib/convex-auth";

afterEach(() => {
  setLiveJobs(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const state = (progress: number, status = "running"): JobState => ({ id: "j", status, stage: null, stageLabel: null, progress, error: null, provider: null });

it("follows pushed progress, never steps back, and stops listening at the end", async () => {
  const fetched = vi.fn(async () => Response.json(state(10)));
  vi.stubGlobal("fetch", fetched);
  let push: (j: JobState) => void = () => {};
  const stop = vi.fn();
  setLiveJobs((_id, onUpdate) => ((push = onUpdate), stop));
  const seen: number[] = [];
  const done = waitForJob("j", (j) => seen.push(j.progress));
  await new Promise((r) => setTimeout(r, 20));
  for (const s of [state(40), state(30), state(100, "succeeded"), state(50)]) push(s);
  expect((await done).status).toBe("succeeded");
  expect(seen).toEqual([10, 40, 100]);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(stop).toHaveBeenCalledTimes(1);
});

it("falls back to polling without Convex", async () => {
  const replies = [state(10), state(100, "succeeded")];
  vi.stubGlobal("fetch", async () => Response.json(replies.shift()));
  expect((await waitForJob("j", () => {})).status).toBe("succeeded");
});

it("signs tokens Convex accepts, and never lets a browser token write", async () => {
  expect(convexUrl()).toBeNull();
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  vi.stubEnv("CONVEX_AUTH_PRIVATE_KEY", Buffer.from(JSON.stringify({ ...(await exportJWK(privateKey)), kid: "k1" })).toString("base64"));
  vi.stubEnv("CONVEX_URL", "https://x.convex.cloud");
  expect(convexUrl()).toBe("https://x.convex.cloud");
  const read = (t: string) => jwtVerify(t, publicKey, { issuer: "https://ugc-market.app/convex", audience: "ugc-market-convex" });
  const ctx = { user: { id: "u1", email: "e", name: "n" }, org: { id: "o1", name: "O" }, permissions: "viewer", onboarded: true };
  const mine = await read(await memberToken(ctx));
  expect(mine.protectedHeader).toMatchObject({ alg: "ES256", kid: "k1", typ: "JWT" });
  expect(mine.payload).toMatchObject({ sub: "u1", orgId: "o1", canEdit: false });
  expect(mine.payload.service).toBeUndefined();
  expect((await read(await serviceToken())).payload.service).toBe(true);
});
