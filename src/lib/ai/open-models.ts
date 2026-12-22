import "server-only";
import { z } from "zod";
import { ProviderError } from "./errors";
import type { LLMProvider, StructuredRequest, TokenUsage } from "./provider";

/**
 * Open-weight models: Ollama on this machine, or Altare's hosted API.
 * They follow a JSON schema well but not with a guarantee, so every reply is checked
 * against the zod schema and gets one corrective retry.
 */
type Message = { role: "system" | "user" | "assistant"; content: string };
type Call = { stage: string; messages: Message[]; schema: Record<string, unknown>; effort: "low" | "medium" | "high"; onUsage?: (u: TokenUsage) => void };

abstract class OpenModelProvider implements LLMProvider {
  abstract id: string;
  abstract label: string;
  staleAfterMinutes = 15;
  protected abstract complete(call: Call): Promise<string>;

  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    const schema = z.toJSONSchema(req.schema) as Record<string, unknown>;
    delete schema.$schema;
    const messages: Message[] = [
      { role: "system", content: req.system },
      { role: "user", content: `${req.prompt}\n\n## Output format\nReply with one JSON object matching this JSON schema, and nothing else:\n${JSON.stringify(schema)}` },
    ];
    for (let attempt = 0; ; attempt++) {
      const text = await this.complete({ stage: req.stage, messages, schema, effort: req.effort ?? "medium", onUsage: req.onUsage });
      const checked = check(req.schema, text);
      if (checked.ok) return checked.value;
      if (attempt === 1) throw new ProviderError(`The ${req.stage} stage returned output that didn't match the expected structure. Try again.`);
      messages.push(
        { role: "assistant", content: text },
        { role: "user", content: `That reply was rejected: ${checked.problem}\nReply again with the complete corrected JSON object and nothing else.` },
      );
    }
  }
}

function check<T>(schema: z.ZodType<T>, text: string): { ok: true; value: T } | { ok: false; problem: string } {
  let json: unknown;
  try {
    json = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return { ok: false, problem: "it was not valid JSON." };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, problem: z.prettifyError(parsed.error).slice(0, 1500) };
}

const outOfRoom = (stage: string) => new ProviderError(`The ${stage} stage ran out of output room. Try again.`);

export class OllamaProvider extends OpenModelProvider {
  private model = process.env.OLLAMA_MODEL || "gpt-oss:20b";
  private url = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/+$/, "");
  // Ollama's own default is as low as 4k and silently drops the start of longer prompts.
  private context = Number(process.env.OLLAMA_CONTEXT) || 32768;
  id = `ollama:${this.model}`;
  label = `Local model (${this.model})`;
  // A full campaign takes minutes on one GPU, and campaigns queue behind each other.
  staleAfterMinutes = 60;

  protected async complete({ stage, messages, schema, effort, onUsage }: Call): Promise<string> {
    let text = "";
    let finish: string | undefined;
    try {
      // Streamed: fetch gives up on a response whose headers take over five minutes.
      const res = await fetch(`${this.url}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: true,
          format: schema,
          truncate: false,
          shift: false,
          keep_alive: "15m",
          // Only gpt-oss takes a level; other models reject it or treat it as on/off.
          ...(this.model.startsWith("gpt-oss") ? { think: effort } : {}),
          options: { num_ctx: this.context, num_predict: 12000 },
        }),
        signal: AbortSignal.timeout(20 * 60 * 1000),
      });
      if (!res.ok || !res.body) {
        const detail = await errorMessage(res);
        if (res.status === 404) throw new ProviderError(`The local model "${this.model}" isn't installed. Run \`ollama pull ${this.model}\`.`);
        throw new ProviderError(`The local model returned an error (${res.status}): ${detail}`);
      }
      const decoder = new TextDecoder();
      let buffer = "";
      const read = (line: string) => {
        if (!line.trim()) return;
        const part = JSON.parse(line) as { message?: { content?: string }; done_reason?: string; error?: string; prompt_eval_count?: number; eval_count?: number };
        if (part.error) throw new ProviderError(`The local model returned an error: ${part.error}`);
        text += part.message?.content ?? "";
        finish = part.done_reason ?? finish;
        if (part.done_reason) onUsage?.({ input: part.prompt_eval_count ?? 0, output: part.eval_count ?? 0, cacheRead: 0, cacheWrite: 0 });
      };
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        lines.forEach(read);
      }
      read(buffer);
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (e instanceof Error && e.name === "TimeoutError") throw new ProviderError(`The local model took too long on the ${stage} stage. Try again.`);
      throw new ProviderError(`Couldn't reach the local model at ${this.url}. Start Ollama (\`ollama serve\`) and retry.`);
    }
    if (finish === "length") throw outOfRoom(stage);
    return text;
  }
}

export class AltareProvider extends OpenModelProvider {
  private model = process.env.ALTARE_MODEL || "deepseek-v4.1-flash";
  private url = (process.env.ALTARE_BASE_URL || "https://inference.altare.global/v1").replace(/\/+$/, "");
  id = `altare:${this.model}`;
  label = `Altare (${this.model})`;

  protected async complete({ stage, messages, schema, effort, onUsage }: Call): Promise<string> {
    const key = process.env.ALTARE_API_KEY;
    if (!key) throw new ProviderError("Altare needs a key. Set ALTARE_API_KEY in .env, then restart the server.");
    const body = JSON.stringify({
      model: this.model,
      messages,
      reasoning_effort: effort,
      max_tokens: 16000,
      response_format: { type: "json_schema", json_schema: { name: "output", strict: true, schema } },
    });
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.url}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body,
          signal: AbortSignal.timeout(280 * 1000),
        });
      } catch {
        throw new ProviderError("Couldn't reach Altare. Check the network and retry.");
      }
      if (res.ok) {
        const reply = (await res.json()) as {
          choices?: { finish_reason?: string; message?: { content?: string | null } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
        };
        // prompt_tokens includes cached ones here; TokenUsage.input doesn't.
        const cacheRead = reply.usage?.prompt_tokens_details?.cached_tokens ?? 0;
        onUsage?.({ input: (reply.usage?.prompt_tokens ?? 0) - cacheRead, output: reply.usage?.completion_tokens ?? 0, cacheRead, cacheWrite: 0 });
        const choice = reply.choices?.[0];
        if (choice?.finish_reason === "length") throw outOfRoom(stage);
        return choice?.message?.content ?? "";
      }
      const wait = Number(res.headers.get("retry-after")) || 2 ** attempt;
      // Altare asks for backoff on these. A plan limit can ask for hours, so long waits fail instead.
      if ([429, 500, 502, 503].includes(res.status) && attempt < 2 && wait <= 60) {
        await res.body?.cancel();
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      const detail = await errorMessage(res);
      if (res.status === 401) throw new ProviderError("Altare rejected the API key. Check ALTARE_API_KEY.");
      throw new ProviderError(`Altare error (${res.status}): ${detail}`);
    }
  }
}

async function errorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const { error } = JSON.parse(text) as { error?: string | { message?: string } };
    return (typeof error === "string" ? error : error?.message) || "no details";
  } catch {
    return text.slice(0, 200) || "no details";
  }
}
