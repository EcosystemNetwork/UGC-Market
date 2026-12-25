import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { member, requireService } from "./access";

/** Server only: set a user's unread count. */
export const publish = mutation({
  args: { userId: v.string(), unread: v.number() },
  returns: v.null(),
  handler: async (ctx, { userId, unread }) => {
    await requireService(ctx);
    const row = await ctx.db.query("inbox").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (!row) await ctx.db.insert("inbox", { userId, unread });
    else if (row.unread !== unread) await ctx.db.patch("inbox", row._id, { unread });
    return null;
  },
});

/** The caller's unread count; null until the server has published one. */
export const unread = query({
  args: {},
  returns: v.union(v.number(), v.null()),
  handler: async (ctx) => {
    const me = await member(ctx);
    if (!me) return null;
    const row = await ctx.db.query("inbox").withIndex("by_user", (q) => q.eq("userId", me.userId)).unique();
    return row?.unread ?? null;
  },
});
