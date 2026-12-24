import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { member, requireService } from "./access";
import { jobStatus } from "./schema";

const fields = {
  jobId: v.string(),
  orgId: v.string(),
  campaignId: v.string(),
  title: v.string(),
  jobType: v.string(),
  status: jobStatus,
  stage: v.union(v.string(), v.null()),
  stageLabel: v.union(v.string(), v.null()),
  progress: v.number(),
  error: v.union(v.string(), v.null()),
  provider: v.union(v.string(), v.null()),
};

/** Server only: copy a job's current state here. Late or repeated calls never move a job backwards. */
export const publish = mutation({
  args: fields,
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireService(ctx);
    const active = args.status === "queued" || args.status === "running";
    const next = { ...args, active, updatedAt: Date.now() };
    const row = await ctx.db.query("jobs").withIndex("by_job", (q) => q.eq("jobId", args.jobId)).unique();
    if (!row) {
      await ctx.db.insert("jobs", next);
      return null;
    }
    const behind = active && (!row.active || args.progress < row.progress || (row.status === "running" && args.status === "queued"));
    if (!behind) await ctx.db.replace("jobs", row._id, next);
    return null;
  },
});

const view = v.object({ ...fields, id: v.string() });

/** One job, if it belongs to the caller's organization. */
export const get = query({
  args: { jobId: v.string() },
  returns: v.union(view, v.null()),
  handler: async (ctx, { jobId }) => {
    const me = await member(ctx);
    if (!me) return null;
    const row = await ctx.db.query("jobs").withIndex("by_job", (q) => q.eq("jobId", jobId)).unique();
    return row && row.orgId === me.orgId ? toView(row) : null;
  },
});

/** Everything the caller's team is generating right now. */
export const active = query({
  args: {},
  returns: v.array(view),
  handler: async (ctx) => {
    const me = await member(ctx);
    if (!me) return [];
    const rows = await ctx.db.query("jobs").withIndex("by_org_and_active", (q) => q.eq("orgId", me.orgId).eq("active", true)).order("desc").take(5);
    return rows.map(toView);
  },
});

function toView<T extends { _id: unknown; _creationTime: number; active: boolean; updatedAt: number; jobId: string }>(row: T) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _id, _creationTime, active, updatedAt, ...rest } = row;
  return { ...rest, id: row.jobId };
}

const KEEP_MS = 24 * 60 * 60 * 1000;

/** Drop copies nothing has touched for a day, including ones a server restart left running. */
export const prune = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db.query("jobs").withIndex("by_updated", (q) => q.lt("updatedAt", Date.now() - KEEP_MS)).take(500);
    for (const row of old) await ctx.db.delete("jobs", row._id);
    return null;
  },
});
