import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { ProviderError } from "./errors";
import { AltareProvider, OllamaProvider } from "./open-models";

export { ProviderError };

/** Tokens billed for one call. `input` excludes cached tokens, as the API reports it. */
export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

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
  /** Called for every answered request, including refused and cut-off ones, which are billed too. */
  onUsage?: (u: TokenUsage) => void;
};

export interface LLMProvider {
  id: string;
  /** Shown in the UI. */
  label: string;
  /** A job still running after this long is treated as interrupted. */
  staleAfterMinutes: number;
  structured<T>(req: StructuredRequest<T>): Promise<T>;
}

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

class AnthropicProvider implements LLMProvider {
  id = `anthropic:${MODEL}`;
  label = `Claude (${MODEL})`;
  staleAfterMinutes = 15;
  private client = new Anthropic();

  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    try {
      // No cache_control: changing output_config.format invalidates the prompt cache and every
      // stage has its own schema, so breakpoints would cost extra writes and never be read.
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
      req.onUsage?.({
        input: res.usage.input_tokens,
        output: res.usage.output_tokens,
        cacheRead: res.usage.cache_read_input_tokens ?? 0,
        cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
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
  label = "Offline generator (no AI model set)";
  staleAfterMinutes = 15;
  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    // Keep progress visible in the UI; tests set MOCK_AI_DELAY_MS=0.
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_AI_DELAY_MS ?? 350)));
    return req.schema.parse(req.mock());
  }
}

let cached: LLMProvider | null = null;

export function getProvider(): LLMProvider {
  if (cached) return cached;
  cached = createProvider(process.env.AI_PROVIDER);
  return cached;
}

function createProvider(forced: string | undefined): LLMProvider {
  switch (forced) {
    case "mock":
      return new MockProvider();
    case "ollama":
      return new OllamaProvider();
    case "altare":
      return new AltareProvider();
    // Signed in with `ant auth login` instead of a key? Set AI_PROVIDER=anthropic; the SDK reads that profile.
    case "anthropic":
      return new AnthropicProvider();
    case undefined:
    case "":
      return process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE
        ? new AnthropicProvider()
        : new MockProvider();
    default:
      // A typo must not quietly fall back to templates.
      throw new ProviderError(`Unknown AI_PROVIDER "${forced}". Use ollama, altare, anthropic or mock.`);
  }
}

export function providerLabel() {
  return getProvider().label;
}
