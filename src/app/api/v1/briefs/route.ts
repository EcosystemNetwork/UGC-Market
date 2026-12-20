import { readJson } from "@/lib/http";
import { runToolHttp } from "@/lib/marketplace/agent-http";

export async function GET(req: Request) {
  return runToolHttp(req, "list_briefs", {});
}

/** Draft a brief; it waits for the owner's approval (see approval_url in the response). */
export async function POST(req: Request) {
  return runToolHttp(req, "create_brief", (await readJson(req)) ?? {});
}
