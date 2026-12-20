import { runToolHttp } from "@/lib/marketplace/agent-http";

/** GET /api/v1/creators?q=&niche=&platform=&type=human|ai|all&max_rate=&country= */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const maxRate = p.get("max_rate");
  return runToolHttp(req, "search_creators", {
    q: p.get("q") ?? undefined,
    niche: p.get("niche") ?? undefined,
    platform: p.get("platform") ?? undefined,
    type: p.get("type") ?? undefined,
    max_rate: maxRate ? Number(maxRate) : undefined,
    country: p.get("country") ?? undefined,
  });
}
