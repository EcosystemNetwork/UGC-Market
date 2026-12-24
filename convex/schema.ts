import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** Fields a product page can fill in the campaign wizard. Lists are one item per line, like the wizard's own fields. */
export const productFields = v.object({
  name: v.string(),
  category: v.string(),
  price: v.string(),
  description: v.string(),
  benefits: v.string(),
  usps: v.string(),
  limitations: v.string(),
  images: v.string(),
});

export const jobStatus = v.union(v.literal("queued"), v.literal("running"), v.literal("succeeded"), v.literal("failed"));

export default defineSchema({
  /** Live copy of generation and render jobs. Postgres stays the record; browsers subscribe to this. */
  jobs: defineTable({
    jobId: v.string(),
    orgId: v.string(),
    campaignId: v.string(),
    title: v.string(),
    jobType: v.string(),
    status: jobStatus,
    active: v.boolean(),
    stage: v.union(v.string(), v.null()),
    stageLabel: v.union(v.string(), v.null()),
    progress: v.number(),
    error: v.union(v.string(), v.null()),
    provider: v.union(v.string(), v.null()),
    updatedAt: v.number(),
  })
    .index("by_job", ["jobId"])
    .index("by_org_and_active", ["orgId", "active"])
    .index("by_updated", ["updatedAt"]),

  /** Unread notification count per user. */
  inbox: defineTable({ userId: v.string(), unread: v.number() }).index("by_user", ["userId"]),

  /** Product pages read with Firecrawl to prefill a campaign. */
  productImports: defineTable({
    orgId: v.string(),
    userId: v.string(),
    campaignId: v.string(),
    url: v.string(),
    status: v.union(v.literal("reading"), v.literal("done"), v.literal("failed")),
    error: v.optional(v.string()),
    product: v.optional(productFields),
  }).index("by_org", ["orgId"]),
});
