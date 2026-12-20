import { err, readJson } from "@/lib/http";
import { runToolHttp } from "@/lib/marketplace/agent-http";

export async function GET(req: Request, { params }: RouteContext<"/api/v1/briefs/[id]">) {
  const { id } = await params;
  return runToolHttp(req, "get_brief", { brief_id: id });
}

/** { action: "close" } */
export async function POST(req: Request, { params }: RouteContext<"/api/v1/briefs/[id]">) {
  const { id } = await params;
  const body = await readJson<{ action?: string }>(req);
  if (body?.action !== "close") return err("action must be close.");
  return runToolHttp(req, "close_brief", { brief_id: id });
}
