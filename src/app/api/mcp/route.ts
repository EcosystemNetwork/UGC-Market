import { NextResponse } from "next/server";
import { baseUrl } from "@/lib/http";
import { agentFromRequest } from "@/lib/marketplace/apikeys";
import { TOOLS, findTool } from "@/lib/marketplace/agent";

/**
 * Remote MCP server (Streamable HTTP, stateless; every response is plain JSON).
 * Connect with:  claude mcp add --transport http ugc-market <APP_URL>/api/mcp --header "Authorization: Bearer ugcm_…"
 */

const SUPPORTED = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "UGC Market: hire UGC creators (real people and openly-AI roster models) for short-form videos. " +
  "Typical flow: search_creators → create_brief → show approval_url to your user → get_brief to watch applicants → accept_application → " +
  "after the owner pays, wait for videos → request_revision or request_release. You cannot publish, pay or release money: a person approves those in the app.";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fault = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function POST(req: Request) {
  const agent = await agentFromRequest(req);
  if ("error" in agent) return NextResponse.json(fault(null, -32001, agent.error), { status: agent.status });

  let payload: Rpc | Rpc[];
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(fault(null, -32700, "Parse error"), { status: 400 });
  }
  const base = baseUrl(req);

  async function handle(m: Rpc) {
    if (m.id === undefined) return null; // notification (e.g. notifications/initialized): no reply
    switch (m.method) {
      case "initialize": {
        const asked = String(m.params?.protocolVersion ?? "");
        return ok(m.id, {
          protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "ugc-market", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return ok(m.id, {});
      case "tools/list":
        return ok(m.id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
      case "tools/call": {
        const tool = findTool(String(m.params?.name ?? ""));
        if (!tool) return fault(m.id, -32602, `Unknown tool: ${String(m.params?.name)}`);
        const args = (m.params?.arguments ?? {}) as Record<string, unknown>;
        const r = await tool.run(agent as Exclude<typeof agent, { error: string }>, args, base);
        return ok(m.id, r.ok
          ? { content: [{ type: "text", text: JSON.stringify(r.data, null, 2) }], structuredContent: r.data as object, isError: false }
          : { content: [{ type: "text", text: r.error }], isError: true });
      }
      default:
        return fault(m.id, -32601, `Method not found: ${m.method}`);
    }
  }

  if (Array.isArray(payload)) {
    const out = (await Promise.all(payload.map(handle))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const res = await handle(payload);
  return res ? NextResponse.json(res) : new NextResponse(null, { status: 202 });
}

/** No server-initiated stream: this server only answers requests. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
