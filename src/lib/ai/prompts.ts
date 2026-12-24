import { isDigital, type CampaignInput } from "../campaign-schema";

export type BrandContext = {
  name: string;
  website?: string | null;
  industry?: string | null;
  description?: string | null;
  audience?: string | null;
  platforms?: string[];
  location?: string | null;
  guidelines?: string | null;
};

/** Shared rules for every stage. Kept byte-stable so the prefix caches. */
export const SYSTEM_BASE = `You are part of UGC Market's campaign generation engine. You write production-ready material for user-generated content (UGC) campaigns that brands hand to creators.

Write like an experienced creative strategist at a performance agency:
- Specific to this product, audience and platform. No filler, no generic marketing adjectives, no "elevate", "unlock", "game-changer".
- Usable as-is by a creator holding a phone: concrete actions, lines, shots and specs.
- Short-form native: hooks land in the first 2 seconds, text overlays are short, pacing is fast.

Trust and compliance rules, which override everything else:
- Never write fabricated testimonials or invent results, statistics, reviews, certifications or endorsements. Creators speak only to their own genuine experience with the product.
- Only claim what the brand's input supports. Where a claim would need substantiation (health, medical, financial, earnings, environmental, "clinically proven", "#1"), list it as prohibited or flag it.
- Paid partnerships must be disclosed clearly (platform paid-partnership label and/or #ad at the start of captions). Gifted product must be disclosed as gifted.
- Do not imply a creator or social account is verified. Do not transfer ownership of creator footage by default; usage is licensed.
- Respect music and copyright: recommend platform-licensed audio or original audio.

Return only the requested JSON structure.`;

export function describeInput(input: CampaignInput, brand: BrandContext): string {
  const lines = (label: string, v: string | string[]) => {
    const val = Array.isArray(v) ? v.join(", ") : v;
    return val && val.trim() ? `${label}: ${val.trim()}` : null;
  };
  return [
    "## Brand",
    lines("Business", brand.name),
    lines("Website", brand.website ?? ""),
    lines("Category", brand.industry ?? ""),
    lines("About", brand.description ?? ""),
    lines("Usual audience", brand.audience ?? ""),
    lines("Location", brand.location ?? ""),
    lines("Brand guidelines", brand.guidelines ?? ""),
    "",
    "## Campaign objectives",
    input.objectives.join(", ") || "(not set)",
    "",
    "## Product",
    isDigital(input.product.kind)
      ? `Type: ${input.product.kind === "app" ? "an app" : "a website"}. It is digital: there is nothing physical to hold, unbox, ship or gift. Show it being used on a phone${input.product.kind === "website" ? " or laptop" : ""}, and send viewers to its link. Never describe screens or features that aren't listed here.`
      : null,
    lines("Name", input.product.name),
    lines("Description", input.product.description),
    lines("Category", input.product.category),
    lines("Website", input.product.website),
    lines("Price", input.product.price),
    lines("Benefits", input.product.benefits),
    lines("Unique selling propositions", input.product.usps),
    lines("Limitations (do not overclaim)", input.product.limitations),
    "",
    "## Audience",
    lines("Age range", input.audience.ageRange),
    lines("Demographics", input.audience.demographics),
    lines("Interests", input.audience.interests),
    lines("Personas", input.audience.personas),
    lines("Geography", input.audience.geography),
    lines("Problems they have", input.audience.problems),
    lines("Desired behavior", input.audience.desiredBehavior),
    "",
    "## Campaign configuration",
    lines("Campaign name", input.config.name),
    lines("Budget", input.config.budget),
    lines("Number of creators", input.config.creatorCount),
    lines("Desired deliverables", input.config.deliverables),
    lines("Campaign duration", input.config.duration),
    lines("Application deadline", input.config.applicationDeadline),
    lines("Content submission deadline", input.config.submissionDeadline),
    lines("Platforms", input.config.platforms),
    lines("Compensation", input.config.compensationType),
    lines("Compensation notes", input.config.compensationNotes),
    "",
    "## Creative direction",
    lines("Styles", input.creative.styles),
    lines("Reference content", input.creative.references),
    lines("Extra instructions", input.creative.instructions),
  ]
    .filter((l) => l !== null)
    .join("\n");
}
