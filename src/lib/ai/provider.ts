import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";

/**
 * Provider abstraction. Every generation stage asks for one structured JSON object
 * matching a zod schema. Swapping providers never touches pipeline code.
 */
export type StructuredRequest<T> = {
  stage: string;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  /** Offline fallback used by the mock provider. May throw to say "needs a real model". */
  mock: () => T;
  effort?: "low" | "medium" | "high";
};

export interface LLMProvider {
  id: string;
  structured<T>(req: StructuredRequest<T>): Promise<T>;
}

export class ProviderError extends Error {}

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

class AnthropicProvider implements LLMProvider {
  id = `anthropic:${MODEL}`;
  private client = new Anthropic();

  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    try {
      const res = await this.client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        output_config: { effort: req.effort ?? "medium", format: zodOutputFormat(req.schema) },
        // On a policy decline the API re-runs the request on a fallback model in the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      if (res.stop_reason === "refusal") {
        throw new ProviderError("The model declined this request. Review the product claims and creative instructions, then try again.");
      }
      if (res.stop_reason === "max_tokens") throw new ProviderError(`The ${req.stage} stage ran out of output room. Try again.`);
      if (!res.parsed_output) throw new ProviderError(`The ${req.stage} stage returned output that didn't match the expected structure.`);
      return res.parsed_output as T;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("Claude rejected the API credentials. Check ANTHROPIC_API_KEY.");
      if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Claude rate limit reached. Wait a minute and retry.");
      if (e instanceof Anthropic.APIConnectionError) throw new ProviderError("Couldn't reach the Claude API. Check the network and retry.");
      if (e instanceof Anthropic.APIError) throw new ProviderError(`Claude API error (${e.status ?? "unknown"}): ${e.message}`);
      throw e;
    }
  }
}

class MockProvider implements LLMProvider {
  id = "offline-template";
  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    // Keep progress visible in the UI; tests set MOCK_AI_DELAY_MS=0.
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_AI_DELAY_MS ?? 350)));
    return req.schema.parse(req.mock());
  }
}

let cached: LLMProvider | null = null;

export function getProvider(): LLMProvider {
  if (cached) return cached;
  const forced = process.env.AI_PROVIDER;
  // Signed in with `ant auth login` instead of a key? Set AI_PROVIDER=anthropic; the SDK reads that profile.
  const hasCreds = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
  cached = forced === "mock" || (!hasCreds && forced !== "anthropic") ? new MockProvider() : new AnthropicProvider();
  return cached;
}

export function providerLabel() {
  const p = getProvider();
  return p.id === "offline-template" ? "Offline generator (no Claude credentials set)" : `Claude (${MODEL})`;
}
