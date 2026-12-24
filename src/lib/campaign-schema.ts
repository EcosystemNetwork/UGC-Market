import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Wizard input                                                        */
/* ------------------------------------------------------------------ */

export const OBJECTIVES = [
  "Brand awareness",
  "Product demonstrations",
  "Product reviews",
  "Testimonials",
  "App promotion",
  "Product launches",
  "Conversion-focused content",
  "Lifestyle content",
  "Unboxing",
  "Educational content",
  "Problem/solution content",
] as const;

export const PLATFORMS = ["TikTok", "Instagram Reels", "YouTube Shorts", "YouTube", "Facebook", "Pinterest", "X", "LinkedIn"] as const;

export const COMPENSATION_TYPES = ["Fixed payment", "Product gifting", "Affiliate commission", "Hybrid compensation"] as const;

export const CREATIVE_STYLES = [
  "Professional",
  "Casual",
  "Entertaining",
  "Educational",
  "Authentic testimonial",
  "Cinematic product presentation",
  "Lifestyle",
  "Direct-response advertising",
  "Trend-inspired concepts",
] as const;

export const DELIVERABLE_OPTIONS = [
  "Short-form vertical video (15–30s)",
  "Short-form vertical video (30–60s)",
  "Long-form video (2–5 min)",
  "Raw footage",
  "Product photos",
  "Hook variations",
  "Voiceover-only cut",
] as const;

/** What a campaign promotes. Apps and websites are shown by their link, so they need no product photo. */
export const PRODUCT_KINDS = ["product", "app", "website"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const KIND_COPY: Record<ProductKind, { option: string; noun: string; name: string; link: string; linkPlaceholder: string; images: string }> = {
  product: { option: "Physical product", noun: "product", name: "Product name", link: "Product page", linkPlaceholder: "https://", images: "Product photo" },
  app: { option: "App", noun: "app", name: "App name", link: "App link", linkPlaceholder: "App Store, Google Play or your site", images: "App screenshot" },
  website: { option: "Website", noun: "website", name: "Website name", link: "Website link", linkPlaceholder: "https://yoursite.com", images: "Website screenshot" },
};

export const isDigital = (kind: ProductKind) => kind !== "product";

/** The link as viewers see it on the end card: store name for app stores, else a short address. "" when it isn't a web address. */
export function shortLink(raw: string): string {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return "";
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return "";
  }
  if (!/^[^.]+(\.[^.]+)+$/.test(u.hostname)) return "";
  if (u.hostname === "apps.apple.com") return "Get it on the App Store";
  if (u.hostname === "play.google.com") return "Get it on Google Play";
  const host = u.hostname.replace(/^www\./, "");
  const full = host + u.pathname.replace(/\/+$/, "");
  return full.length <= 36 ? full : host;
}

export type CampaignInput = {
  objectives: string[];
  product: {
    kind: ProductKind;
    name: string;
    description: string;
    category: string;
    website: string;
    price: string;
    benefits: string;
    usps: string;
    images: string; // newline-separated URLs: product photos, or screenshots of an app or website
    limitations: string;
  };
  audience: {
    ageRange: string;
    demographics: string;
    interests: string;
    personas: string;
    geography: string;
    problems: string;
    desiredBehavior: string;
  };
  config: {
    name: string;
    budget: string;
    creatorCount: string;
    deliverables: string[];
    duration: string;
    applicationDeadline: string;
    submissionDeadline: string;
    platforms: string[];
    compensationType: string;
    compensationNotes: string;
  };
  creative: {
    styles: string[];
    references: string; // newline-separated URLs
    instructions: string;
  };
};

export function emptyInput(): CampaignInput {
  return {
    objectives: [],
    product: { kind: "product", name: "", description: "", category: "", website: "", price: "", benefits: "", usps: "", images: "", limitations: "" },
    audience: { ageRange: "", demographics: "", interests: "", personas: "", geography: "", problems: "", desiredBehavior: "" },
    config: {
      name: "",
      budget: "",
      creatorCount: "",
      deliverables: [],
      duration: "",
      applicationDeadline: "",
      submissionDeadline: "",
      platforms: [],
      compensationType: "",
      compensationNotes: "",
    },
    creative: { styles: [], references: "", instructions: "" },
  };
}

/** Merge a partial/unknown stored value onto the empty shape so the UI never sees undefined. */
export function normalizeInput(raw: unknown): CampaignInput {
  const base = emptyInput();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const obj = (k: string) => (r[k] && typeof r[k] === "object" ? (r[k] as Record<string, unknown>) : {});
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const pick = <T extends Record<string, unknown>>(target: T, src: Record<string, unknown>): T => {
    const out = { ...target };
    for (const key of Object.keys(target)) {
      const cur = target[key];
      const val = src[key];
      if (Array.isArray(cur)) (out as Record<string, unknown>)[key] = strs(val);
      else if (typeof val === "string") (out as Record<string, unknown>)[key] = val;
    }
    return out;
  };
  const product = pick(base.product, obj("product"));
  if (!PRODUCT_KINDS.includes(product.kind)) product.kind = "product";
  return {
    objectives: strs(r.objectives),
    product,
    audience: pick(base.audience, obj("audience")),
    config: pick(base.config, obj("config")),
    creative: pick(base.creative, obj("creative")),
  };
}

/** Fields that must be filled before generation is allowed. */
export function missingRequired(input: CampaignInput): string[] {
  const missing: string[] = [];
  if (input.objectives.length === 0) missing.push("At least one campaign objective");
  const copy = KIND_COPY[input.product.kind];
  if (!input.product.name.trim()) missing.push(copy.name);
  if (!input.product.description.trim()) missing.push(`${copy.option === "Physical product" ? "Product" : copy.option} description`);
  if (isDigital(input.product.kind) && !shortLink(input.product.website)) missing.push(copy.link);
  if (!input.audience.ageRange.trim() && !input.audience.demographics.trim() && !input.audience.personas.trim())
    missing.push("Audience (age range, demographics or personas)");
  if (!input.config.name.trim()) missing.push("Campaign name");
  if (input.config.platforms.length === 0) missing.push("At least one social platform");
  if (!input.config.compensationType) missing.push("Compensation type");
  return missing;
}

/* ------------------------------------------------------------------ */
/* Generated sections                                                  */
/* ------------------------------------------------------------------ */

export const StrategySchema = z.object({
  overview: z.string(),
  objectives: z.array(z.string()),
  targetAudience: z.string(),
  painPoints: z.array(z.string()),
  coreMessage: z.string(),
  uniqueSellingPropositions: z.array(z.string()),
  contentStrategy: z.string(),
  platformRecommendations: z.array(z.object({ platform: z.string(), why: z.string(), formatTips: z.string() })),
  recommendedCreatorProfiles: z.array(z.object({ profile: z.string(), why: z.string() })),
});

export const BriefSchema = z.object({
  campaignDescription: z.string(),
  brandBackground: z.string(),
  productInformation: z.string(),
  campaignObjectives: z.array(z.string()),
  creatorExpectations: z.array(z.string()),
  contentRequirements: z.array(z.string()),
  mandatoryTalkingPoints: z.array(z.string()),
  prohibitedClaims: z.array(z.string()),
  requiredDisclosures: z.array(z.string()),
  submissionInstructions: z.array(z.string()),
  timeline: z.array(z.object({ milestone: z.string(), date: z.string() })),
});

export const ConceptsSchema = z.object({
  concepts: z.array(
    z.object({
      title: z.string(),
      format: z.string(),
      openingHook: z.string(),
      storyline: z.string(),
      visualDirection: z.string(),
      setting: z.string(),
      emotionalAngle: z.string(),
      callToAction: z.string(),
      estimatedDuration: z.string(),
    }),
  ),
});

export const ScriptsSchema = z.object({
  scripts: z.array(
    z.object({
      title: z.string(),
      basedOnConcept: z.string(),
      openingHook: z.string(),
      scenes: z.array(
        z.object({
          scene: z.string(),
          dialogue: z.string(),
          voiceover: z.string(),
          onScreenText: z.string(),
          visualInstructions: z.string(),
          productPlacement: z.string(),
        }),
      ),
      closingCta: z.string(),
    }),
  ),
  alternativeHooks: z.array(z.string()),
});

export const ShotListSchema = z.object({
  shots: z.array(
    z.object({
      shot: z.string(),
      type: z.string(), // Opening shot | Product close-up | Demonstration | Lifestyle | Reaction | Supporting | Final CTA
      description: z.string(),
      framing: z.string(),
      notes: z.string(),
    }),
  ),
  equipmentTips: z.array(z.string()),
});

export const DeliverablesSchema = z.object({
  items: z.array(
    z.object({
      deliverable: z.string(),
      quantity: z.string(),
      duration: z.string(),
      aspectRatio: z.string(),
      resolution: z.string(),
      fileFormat: z.string(),
    }),
  ),
  captionsRequired: z.string(),
  rawFootageRequired: z.string(),
  revisionsIncluded: z.string(),
  submissionMethod: z.string(),
  usageRights: z.object({
    ownership: z.string(),
    license: z.string(),
    permittedPlatforms: z.string(),
    duration: z.string(),
    geography: z.string(),
    paidAdvertising: z.string(),
    editingRights: z.string(),
    exclusivity: z.string(),
    attribution: z.string(),
  }),
});

export const MarketingSchema = z.object({
  campaignTitle: z.string(),
  thumbnailConcept: z.string(),
  marketplaceDescription: z.string(),
  creatorRecruitmentPost: z.string(),
  socialAnnouncement: z.string(),
  emailInvitation: z.object({ subject: z.string(), body: z.string() }),
  creatorFaq: z.array(z.object({ question: z.string(), answer: z.string() })),
});

export const AdminSchema = z.object({
  timeline: z.array(z.object({ phase: z.string(), dates: z.string(), owner: z.string() })),
  creatorChecklist: z.array(z.string()),
  submissionChecklist: z.array(z.string()),
  approvalCriteria: z.array(z.string()),
  revisionCriteria: z.array(z.string()),
  completionChecklist: z.array(z.string()),
});

export const QualitySchema = z.object({
  scores: z.array(z.object({ criterion: z.string(), score: z.number(), explanation: z.string() })),
  complianceFlags: z.array(z.object({ issue: z.string(), location: z.string(), fix: z.string() })),
  requiredDisclosures: z.array(z.string()),
  summary: z.string(),
});

export const SECTION_SCHEMAS = {
  strategy: StrategySchema,
  brief: BriefSchema,
  concepts: ConceptsSchema,
  scripts: ScriptsSchema,
  shotList: ShotListSchema,
  deliverables: DeliverablesSchema,
  marketing: MarketingSchema,
  admin: AdminSchema,
  quality: QualitySchema,
} as const;

export type SectionKey = keyof typeof SECTION_SCHEMAS;
export type SectionContent<K extends SectionKey> = z.infer<(typeof SECTION_SCHEMAS)[K]>;

export const SECTION_META: Record<SectionKey, { title: string; blurb: string }> = {
  strategy: { title: "Strategy", blurb: "Audience, message, platforms and creator profiles." },
  brief: { title: "Creator brief", blurb: "What creators read before they film." },
  concepts: { title: "Video concepts", blurb: "Distinct creative directions with hooks." },
  scripts: { title: "Scripts", blurb: "Scene-by-scene scripts and alternative hooks." },
  shotList: { title: "Shot list", blurb: "The filming checklist." },
  deliverables: { title: "Deliverables", blurb: "Specs, revisions and usage rights." },
  marketing: { title: "Recruitment kit", blurb: "Listing copy, posts, invitation and FAQ." },
  admin: { title: "Administration", blurb: "Timeline, checklists, approval and revision criteria." },
  quality: { title: "Quality check", blurb: "Explained scores and compliance flags." },
};

export const SECTION_ORDER: SectionKey[] = ["strategy", "brief", "concepts", "scripts", "shotList", "deliverables", "marketing", "admin", "quality"];

/** Sections written around the one selected script, in the order they are rebuilt. */
export const SCRIPT_DERIVED: SectionKey[] = ["shotList", "deliverables", "brief"];

export function isSectionKey(k: string): k is SectionKey {
  return k in SECTION_SCHEMAS;
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */

export const CAMPAIGN_STATUSES = [
  "draft",
  "generated",
  "ready_to_publish",
  "published",
  "recruiting",
  "creator_selection",
  "in_production",
  "review",
  "revision_requested",
  "completed",
  "cancelled",
  "archived",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export function statusLabel(s: string): string {
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Statuses a brand can set by hand in Phase 1 (the rest belong to marketplace flows). */
export const MANUAL_STATUSES: CampaignStatus[] = ["draft", "generated", "ready_to_publish", "completed", "cancelled", "archived"];
