import { apiCtx, err } from "@/lib/http";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { campaignMarkdown } from "@/lib/render";
import { audit } from "@/lib/audit";

export async function GET(req: Request, { params }: RouteContext<"/api/campaigns/[id]/export">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) return err("Campaign not found", 404);
  const format = new URL(req.url).searchParams.get("format") === "json" ? "json" : "md";
  const secs = await currentSections(c.id);
  const content = Object.fromEntries(Object.entries(secs).map(([k, s]) => [k, s!.content]));
  const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "campaign";
  await audit(ctx.org.id, ctx.user.id, `campaign.exported.${format}`, "campaign", c.id);
  const body = format === "json" ? JSON.stringify({ name: c.name, status: c.status, input: c.input, sections: content }, null, 2) : campaignMarkdown(c.name, content);
  return new Response(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json" : "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.${format}"`,
    },
  });
}
