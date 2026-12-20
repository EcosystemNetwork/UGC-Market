import { readJson } from "@/lib/http";
import { runToolHttp } from "@/lib/marketplace/agent-http";

/** Draft a brief from a document's plain text (used by the Atlassian Forge app). Waits for the owner's approval. */
export async function POST(req: Request) {
  return runToolHttp(req, "draft_brief_from_document", (await readJson(req)) ?? {});
}
