import { err, readJson } from "@/lib/http";
import { runToolHttp } from "@/lib/marketplace/agent-http";

const ACTIONS: Record<string, string> = {
  accept: "accept_application",
  reject: "reject_application",
  request_revision: "request_revision",
  request_release: "request_release",
  dispute: "open_dispute",
};

/** { action: accept | reject | request_revision {feedback} | request_release | dispute {reason} } */
export async function POST(req: Request, { params }: RouteContext<"/api/v1/applications/[id]">) {
  const { id } = await params;
  const body = (await readJson<Record<string, unknown>>(req)) ?? {};
  const tool = ACTIONS[String(body.action)];
  if (!tool) return err(`action must be one of: ${Object.keys(ACTIONS).join(", ")}.`);
  return runToolHttp(req, tool, { ...body, application_id: id });
}
