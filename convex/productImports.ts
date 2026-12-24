import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, mutation, query } from "./_generated/server";
import { member } from "./access";
import { pageUrl, scrapeError, scrapeRequest, toProduct } from "./firecrawl";
import { productFields } from "./schema";

const PER_HOUR = 20;

/** Read a product page in the background. Subscribe to `get` for the result. */
export const start = mutation({
  args: { campaignId: v.string(), url: v.string() },
  returns: v.id("productImports"),
  handler: async (ctx, args) => {
    const me = await member(ctx);
    if (!me) throw new ConvexError("Sign in again to import a product.");
    if (!me.canEdit) throw new ConvexError("Your role can't make changes.");
    const url = pageUrl(args.url);
    if (!url) throw new ConvexError("Enter the product page's full web address.");
    const since = Date.now() - 60 * 60 * 1000;
    const recent = await ctx.db.query("productImports").withIndex("by_org", (q) => q.eq("orgId", me.orgId).gt("_creationTime", since)).take(PER_HOUR);
    if (recent.length >= PER_HOUR) throw new ConvexError("That's a lot of imports for one hour. Try again later.");
    const id = await ctx.db.insert("productImports", { orgId: me.orgId, userId: me.userId, campaignId: args.campaignId, url, status: "reading" });
    await ctx.scheduler.runAfter(0, internal.productImports.read, { id, url });
    return id;
  },
});

export const get = query({
  args: { id: v.id("productImports") },
  returns: v.union(
    v.object({ status: v.string(), url: v.string(), error: v.union(v.string(), v.null()), product: v.union(productFields, v.null()) }),
    v.null(),
  ),
  handler: async (ctx, { id }) => {
    const me = await member(ctx);
    const row = me && (await ctx.db.get("productImports", id));
    if (!row || row.orgId !== me.orgId) return null;
    return { status: row.status, url: row.url, error: row.error ?? null, product: row.product ?? null };
  },
});

export const read = internalAction({
  args: { id: v.id("productImports"), url: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, url }): Promise<null> => {
    const fail = (error: string): Promise<null> => ctx.runMutation(internal.productImports.finish, { id, error });
    const key = process.env.FIRECRAWL_API_KEY;
    if (!key) return await fail("Product import isn't set up yet: FIRECRAWL_API_KEY is missing in Convex.");
    try {
      const res = await fetch(`${process.env.FIRECRAWL_API_URL || "https://api.firecrawl.dev"}/v2/scrape`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(scrapeRequest(url)),
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) {
        console.error("[firecrawl]", res.status, (await res.text()).slice(0, 300));
        return await fail(scrapeError(res.status));
      }
      const product = toProduct(((await res.json()) as { data?: unknown }).data);
      if (!product) return await fail("That page doesn't look like a single product. Link to the product's own page, or the app or website's home page.");
      return await ctx.runMutation(internal.productImports.finish, { id, product });
    } catch (e) {
      console.error("[firecrawl]", e);
      return await fail(scrapeError(0));
    }
  },
});

export const finish = internalMutation({
  args: { id: v.id("productImports"), product: v.optional(productFields), error: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, product, error }) => {
    await ctx.db.patch("productImports", id, product ? { status: "done", product } : { status: "failed", error });
    return null;
  },
});
