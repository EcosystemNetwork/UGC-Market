import "server-only";
import { baseUrl, err, json } from "@/lib/http";
import { agentFromRequest } from "./apikeys";
import { findTool } from "./agent";

/** Authenticate the API key, run one agent tool, and answer as REST JSON. */
export async function runToolHttp(req: Request, name: string, args: Record<string, unknown>) {
  const agent = await agentFromRequest(req);
  if ("error" in agent) return err(agent.error, agent.status);
  const r = await findTool(name)!.run(agent, args, baseUrl(req));
  return r.ok ? json(r.data) : err(r.error, r.status);
}
