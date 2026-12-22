// Ollama and Altare providers, against a stub HTTP server. No model is called.
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

type Reply = { status?: number; headers?: Record<string, string>; body: string };
type Seen = { url: string; auth?: string; body: Record<string, unknown> & { messages: { role: string; content: string }[] } };

let server: Server;
let base: string;
let replies: Reply[] = [];
let seen: Seen[] = [];

async function readBody(req: IncomingMessage) {
  let s = "";
  for await (const c of req) s += c;
  return JSON.parse(s);
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    seen.push({ url: req.url!, auth: req.headers.authorization, body: await readBody(req) });
    const r = replies.shift() ?? { status: 599, body: "unexpected call" };
    res.writeHead(r.status ?? 200, r.headers);
    // Split mid-line so the stream reader has to reassemble lines.
    const mid = Math.floor(r.body.length / 2);
    res.write(r.body.slice(0, mid));
    setTimeout(() => res.end(r.body.slice(mid)), 5);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  replies = [];
  seen = [];
  vi.resetModules();
  vi.stubEnv("OLLAMA_URL", base);
  vi.stubEnv("OLLAMA_MODEL", "gpt-oss:20b");
  vi.stubEnv("ALTARE_BASE_URL", `${base}/v1`);
  vi.stubEnv("ALTARE_API_KEY", "alt_inf_test");
  vi.stubEnv("ALTARE_MODEL", "");
});
afterEach(() => vi.unstubAllEnvs());

const schema = z.object({ title: z.string(), score: z.number() });
const good = JSON.stringify({ title: "Café", score: 3 });

async function ask(provider: string, onUsage?: (u: unknown) => void) {
  vi.stubEnv("AI_PROVIDER", provider);
  const { getProvider } = await import("@/lib/ai/provider");
  return getProvider().structured({ stage: "test", schema, system: "sys", prompt: "ask", mock: () => ({ title: "", score: 0 }), onUsage });
}

const ollama = (text: string, done_reason = "stop"): Reply => ({
  body: [...text].map((c) => JSON.stringify({ message: { content: c } })).join("\n") + "\n" + JSON.stringify({ message: { content: "" }, done: true, done_reason }) + "\n",
});
const altare = (content: string, finish_reason = "stop"): Reply => ({ body: JSON.stringify({ choices: [{ finish_reason, message: { content } }] }) });
const altareError = (status: number, message: string, headers?: Record<string, string>): Reply => ({ status, headers, body: JSON.stringify({ error: { message } }) });

describe("local model (Ollama)", () => {
  it("sends the schema and a large context, and joins the streamed reply", async () => {
    replies = [ollama(good)];
    expect(await ask("ollama")).toEqual({ title: "Café", score: 3 });
    expect(seen[0].url).toBe("/api/chat");
    expect(seen[0].body).toMatchObject({ model: "gpt-oss:20b", truncate: false, options: { num_ctx: 32768 }, format: { required: ["title", "score"] } });
  });

  it("tells the model what was wrong and accepts the corrected reply", async () => {
    replies = [ollama('{"title":"x"}'), ollama(good)];
    expect(await ask("ollama")).toEqual({ title: "Café", score: 3 });
    expect(seen[1].body.messages.at(-1)!.content).toMatch(/score/);
  });

  it("fails after one correction rather than saving bad output", async () => {
    replies = [ollama("nope"), ollama("still nope")];
    await expect(ask("ollama")).rejects.toThrow(/didn't match the expected structure/);
    expect(seen).toHaveLength(2);
  });

  it("explains a cut-off reply, a missing model and a stopped server", async () => {
    replies = [ollama('{"title":"x', "length")];
    await expect(ask("ollama")).rejects.toThrow(/ran out of output room/);
    replies = [{ status: 404, body: '{"error":"model not found"}' }];
    await expect(ask("ollama")).rejects.toThrow(/ollama pull gpt-oss:20b/);
    vi.resetModules();
    vi.stubEnv("OLLAMA_URL", "http://127.0.0.1:1");
    await expect(ask("ollama")).rejects.toThrow(/Start Ollama/);
  });
});

describe("Altare", () => {
  it("sends the key and a strict JSON schema", async () => {
    replies = [altare(good)];
    expect(await ask("altare")).toEqual({ title: "Café", score: 3 });
    expect(seen[0]).toMatchObject({ url: "/v1/chat/completions", auth: "Bearer alt_inf_test" });
    expect(seen[0].body).toMatchObject({ model: "deepseek-v4.1-flash", response_format: { type: "json_schema", json_schema: { strict: true } } });
  });

  it("retries a busy model, but not a missing balance or an hours-long plan limit", async () => {
    replies = [altareError(429, "busy", { "retry-after": "1" }), altare(good)];
    expect(await ask("altare")).toEqual({ title: "Café", score: 3 });

    seen = [];
    replies = [altareError(402, "Your team has no Token Plan or API credit.")];
    await expect(ask("altare")).rejects.toThrow("Altare error (402): Your team has no Token Plan or API credit.");
    replies = [altareError(429, "Weekly limit reached", { "retry-after": "7200" })];
    await expect(ask("altare")).rejects.toThrow(/Weekly limit reached/);
    expect(seen).toHaveLength(2);
  });

  it("asks for a key when none is set", async () => {
    vi.stubEnv("ALTARE_API_KEY", "");
    await expect(ask("altare")).rejects.toThrow(/ALTARE_API_KEY/);
  });
});

it("reports tokens, counting cached ones separately", async () => {
  const used: unknown[] = [];
  const tokens = { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 60 } };
  replies = [{ body: JSON.stringify({ ...JSON.parse(altare(good).body), usage: tokens }) }];
  await ask("altare", (u) => used.push(u));
  vi.resetModules();
  replies = [{ body: JSON.stringify({ message: { content: good }, done_reason: "stop", prompt_eval_count: 50, eval_count: 9 }) + "\n" }];
  await ask("ollama", (u) => used.push(u));
  expect(used).toEqual([
    { input: 40, output: 20, cacheRead: 60, cacheWrite: 0 },
    { input: 50, output: 9, cacheRead: 0, cacheWrite: 0 },
  ]);
});

it("rejects an unknown AI_PROVIDER instead of falling back to templates", async () => {
  await expect(ask("olama")).rejects.toThrow(/Unknown AI_PROVIDER/);
});
