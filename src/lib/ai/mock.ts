/**
 * Offline generator. Builds complete, schema-valid campaign sections from the wizard
 * input with deterministic templates, so the product works end to end without an
 * API key. Output is clearly more formulaic than Claude's; the UI labels it.
 */
import type { Script } from "../selections";
import { isDigital, type CampaignInput, type SectionContent, type SectionKey } from "../campaign-schema";
import type { BrandContext } from "./prompts";

export type Analysis = {
  productSummary: string;
  keyBenefits: string[];
  proofPoints: string[];
  claimRisks: string[];
  categoryInsight: string;
};
export type Audience = {
  primaryPersona: string;
  segments: string[];
  painPoints: string[];
  motivations: string[];
  objections: string[];
  languageCues: string[];
};

const split = (s: string) =>
  s
    .split(/\n|;|,(?![^(]*\))/)
    .map((x) => x.trim().replace(/^[-•*]\s*/, ""))
    .filter(Boolean);

function rot<T>(arr: T[], seed: number): T[] {
  if (arr.length === 0) return arr;
  const k = seed % arr.length;
  return [...arr.slice(k), ...arr.slice(0, k)];
}

function ctx(input: CampaignInput, brand: BrandContext) {
  const product = input.product.name || "the product";
  const brandName = brand.name || "the brand";
  const benefits = split(input.product.benefits);
  const usps = split(input.product.usps);
  const problems = split(input.audience.problems);
  const platforms = input.config.platforms.length ? input.config.platforms : ["TikTok", "Instagram Reels"];
  const audience =
    [input.audience.ageRange && `${input.audience.ageRange}-year-olds`, input.audience.demographics, input.audience.personas]
      .filter(Boolean)
      .join(", ") || brand.audience || "the core customer";
  const objective = input.objectives[0] || "Product demonstrations";
  const creators = Number(input.config.creatorCount) || 5;
  const gifted = /gift/i.test(input.config.compensationType);
  return {
    product,
    brandName,
    benefits: benefits.length ? benefits : [`${product} fits into a daily routine`, "Easy to use", "Noticeable difference in day-to-day use"],
    usps: usps.length ? usps : benefits.slice(0, 2).length ? benefits.slice(0, 2) : [`What makes ${product} different from what they use now`],
    problems: problems.length ? problems : [`Current options don't fit their routine`, "Too much time spent on workarounds"],
    platforms,
    audience,
    objective,
    creators,
    gifted,
    category: input.product.category || brand.industry || "consumer product",
    styles: input.creative.styles.length ? input.creative.styles : ["Authentic testimonial", "Casual"],
  };
}

export function mockAnalysis(input: CampaignInput, brand: BrandContext): Analysis {
  const c = ctx(input, brand);
  return {
    productSummary: `${c.product} by ${c.brandName}: ${input.product.description || "a " + c.category}.`,
    keyBenefits: c.benefits,
    proofPoints: [
      "What a viewer can see on camera: the product being used, start to finish",
      input.product.price ? `Price point (${input.product.price}) stated plainly` : isDigital(input.product.kind) ? "Clear explanation of what it does" : "Clear explanation of what's in the box",
      ...c.usps.map((u) => `On-camera demonstration of: ${u}`),
    ],
    claimRisks: [
      "Before/after or results claims beyond the creator's own experience",
      "Comparative claims (\"best\", \"#1\", \"better than X\") without substantiation",
      ...(input.product.limitations ? [`Anything contradicting the stated limitations: ${input.product.limitations}`] : []),
    ],
    categoryInsight: `In ${c.category}, short-form UGC that shows real use beats polished claims. Viewers want to see the product in a normal setting before they trust it.`,
  };
}

export function mockAudience(input: CampaignInput, brand: BrandContext): Audience {
  const c = ctx(input, brand);
  return {
    primaryPersona: c.audience,
    segments: [c.audience, ...(input.audience.interests ? [`People into ${input.audience.interests}`] : []), "Existing category buyers looking to switch"],
    painPoints: c.problems,
    motivations: c.benefits.slice(0, 3),
    objections: ["Is it worth the price?", "Will it actually work for someone like me?", "Is this just another ad?"],
    languageCues: ["Plain, first-person language", "Show, don't tell", "Name the problem in the first line"],
  };
}

/** `script` is the brand's selected script, for the sections built around it. */
type MockOpts = { seed?: number; script?: Script };

export function mockSection<K extends SectionKey>(
  key: K,
  input: CampaignInput,
  brand: BrandContext,
  opts: MockOpts = {},
): SectionContent<K> {
  const c = ctx(input, brand);
  const s = opts.seed ?? 0;
  const script = opts.script;
  const appDeadline = input.config.applicationDeadline || "TBD";
  const subDeadline = input.config.submissionDeadline || "TBD";
  const disclosure = c.gifted
    ? "Disclose the product was gifted: use the platform's paid-partnership/branded-content label where available and write \"#gifted\" or \"Gifted by " + c.brandName + "\" at the start of the caption."
    : "Turn on the platform's paid-partnership label and start the caption with \"#ad\" or \"Paid partnership with " + c.brandName + "\".";

  const hooks = rot(
    [
      `I didn't expect ${c.product} to fix this, but here we are.`,
      `If you ${c.problems[0].toLowerCase().replace(/\.$/, "")}, watch this.`,
      `Things I stopped doing after trying ${c.product}.`,
      `Honest first impressions of ${c.product}.`,
      `POV: you finally found something for ${c.problems[0].toLowerCase().replace(/\.$/, "")}.`,
      `Here's how I actually use ${c.product} every day.`,
      `Is ${c.product} worth it? Let me show you.`,
      `Three things nobody tells you about ${c.product}.`,
    ],
    s,
  );

  const conceptBank = [
    {
      title: "First impressions, unfiltered",
      format: isDigital(input.product.kind) ? "Talking head + screen recording" : "Talking head + unboxing",
      emotionalAngle: "Curiosity and honesty",
      setting: "Creator's kitchen table or desk, natural light",
      storyline: `Creator opens ${c.product}, reacts on camera, tries it for the first time and says what surprised them.`,
      visualDirection: "Handheld, eye-level, quick cuts between face and product.",
    },
    {
      title: "The problem, then the fix",
      format: "Problem/solution",
      emotionalAngle: "Relief",
      setting: "Where the problem actually happens in daily life",
      storyline: `Open on the frustration (${c.problems[0]}). Cut to ${c.product} in use. End on the moment it's handled.`,
      visualDirection: "Two-part structure; desaturate or slow the problem half, brighten the solution half.",
    },
    {
      title: "A day with it",
      format: "Day-in-the-life vlog",
      emotionalAngle: "Aspiration and routine",
      setting: "Morning-to-evening snippets across real locations",
      storyline: `Three to five quick moments across a day where ${c.product} shows up naturally.`,
      visualDirection: "Timestamp overlays, B-roll heavy, voiceover narration.",
    },
    {
      title: "Three things I like",
      format: "Listicle review",
      emotionalAngle: "Trust through specifics",
      setting: "Clean background, product in hand",
      storyline: `Creator counts down three specific features: ${c.usps.slice(0, 3).join("; ")}.`,
      visualDirection: "Number overlays, close-up for each feature, fast pacing.",
    },
    {
      title: "Show me how",
      format: "Tutorial / demo",
      emotionalAngle: "Confidence",
      setting: "Where the product is used",
      storyline: `Step-by-step: how to use ${c.product} in under 30 seconds, with one tip most people miss.`,
      visualDirection: "Top-down or over-the-shoulder; step numbers on screen.",
    },
    {
      title: "Answering the comments",
      format: "Reply-to-comment video",
      emotionalAngle: "Skepticism resolved",
      setting: "Green-screen over a (real or staged-as-example) comment question",
      storyline: `Creator answers a common objection ("Is it worth it?") by showing the product rather than claiming.`,
      visualDirection: "Platform reply sticker, direct-to-camera, quick demo cutaway.",
    },
    {
      title: "Trend remix",
      format: "Trend-inspired",
      emotionalAngle: "Fun and shareable",
      setting: "Wherever suits the current trend",
      storyline: `Adapt a current trending format or sound to reveal ${c.product}, keeping the product the payoff.`,
      visualDirection: "Use platform-licensed trending audio only; transition on the beat to the product reveal.",
    },
  ];

  switch (key) {
    case "strategy":
      return {
        overview: `${input.config.name || c.product + " UGC campaign"}: ${c.creators} creators producing ${c.objective.toLowerCase()} content for ${c.platforms.join(" and ")} that shows ${c.product} solving a real problem for ${c.audience}.`,
        objectives: input.objectives.length ? input.objectives.map((o) => `${o}: content that ${o.toLowerCase().includes("conversion") ? "drives a clear next step" : "earns attention and trust"}`) : [`${c.objective}`],
        targetAudience: c.audience + (input.audience.geography ? ` in ${input.audience.geography}` : ""),
        painPoints: c.problems,
        coreMessage: `${c.product} makes ${c.problems[0].toLowerCase().replace(/\.$/, "")} one less thing to deal with.`,
        uniqueSellingPropositions: c.usps,
        contentStrategy: `Lead with the problem in the first two seconds, prove it on camera with real use, and close with a single clear CTA. Mix ${c.styles.join(", ").toLowerCase()} styles across creators so the brand gets a spread of angles to test.`,
        platformRecommendations: c.platforms.map((p) => ({
          platform: p,
          why: /tiktok/i.test(p) ? "Discovery-led feed rewards native, unpolished creator video." : /instagram/i.test(p) ? "Reels reach non-followers; strong for lifestyle and aesthetic proof." : /youtube/i.test(p) ? "Search-driven; good for demos and longer reviews." : "Reaches the audience where they already browse.",
          formatTips: /youtube$/i.test(p) ? "16:9 or 9:16 Shorts; chapters for longer reviews." : "9:16, captions burned in, hook in the first 2 seconds, under 45 seconds.",
        })),
        recommendedCreatorProfiles: [
          { profile: `Creators who already make ${c.category} content`, why: "Their audience expects this kind of recommendation." },
          { profile: `Creators who match the audience (${c.audience})`, why: "Viewers trust people like themselves." },
          { profile: "Professional UGC creators with strong demo portfolios", why: "Reliable hooks and clean footage for paid ads, regardless of follower count." },
        ],
      } as SectionContent<K>;

    case "brief":
      return {
        campaignDescription: `We're looking for ${c.creators} creators to make ${c.objective.toLowerCase()} videos about ${c.product} for ${c.platforms.join(", ")}.`,
        brandBackground: brand.description || `${c.brandName} makes ${c.category} products.`,
        productInformation: [input.product.description, input.product.price && `Price: ${input.product.price}.`, input.product.website && `Website: ${input.product.website}`].filter(Boolean).join(" ") || c.product,
        campaignObjectives: input.objectives.length ? input.objectives : [c.objective],
        creatorExpectations: [
          "Use the product yourself before filming and speak only to your own experience.",
          "Film in your own space with natural light; authenticity beats polish.",
          "Hit the hook in the first 2 seconds.",
          "Keep the product visible and in use, not just held.",
          "Meet the submission deadline and respond to revision notes within 48 hours.",
        ],
        contentRequirements: [
          ...(script ? [`Film "${script.title}" scene by scene, ending on: "${script.closingCta}"`] : []),
          `Vertical 9:16, ${input.config.deliverables[0] || "15–45 seconds"}`,
          "Clear audio; no copyrighted music (use platform-licensed or original audio).",
          "Burned-in captions or on-screen text for key points.",
          "Show the product name/packaging clearly at least once.",
        ],
        mandatoryTalkingPoints: (script ? [`Open with: "${script.openingHook}"`] : []).concat(c.usps.slice(0, 3).concat(c.benefits.slice(0, 1))),
        prohibitedClaims: [
          "Any result you haven't personally experienced.",
          "Medical, health, financial or earnings claims.",
          "\"Best\", \"#1\", or comparisons to named competitors.",
          ...(input.product.limitations ? [`Anything implying: ${input.product.limitations}`] : []),
        ],
        requiredDisclosures: [disclosure],
        submissionInstructions: [
          "Upload final video(s) in the highest quality available (MP4/MOV).",
          "Include the caption text you'd post with it.",
          input.config.deliverables.some((d) => /raw/i.test(d)) ? "Include raw footage clips." : "Raw footage on request.",
          `Submit by ${subDeadline}.`,
        ],
        timeline: [
          { milestone: "Applications close", date: appDeadline },
          { milestone: "Creators selected and product shipped", date: "Within 5 days of selection" },
          { milestone: "First drafts due", date: subDeadline },
          { milestone: "Revisions returned", date: "Within 3 days of feedback" },
        ],
      } as SectionContent<K>;

    case "concepts":
      return {
        concepts: rot(conceptBank, s)
          .slice(0, 5)
          .map((cc, i) => ({
            ...cc,
            openingHook: hooks[i % hooks.length],
            callToAction: /conversion|app/i.test(c.objective) ? `Tap the link to try ${c.product}.` : `Follow ${c.brandName} / check out ${c.product}.`,
            estimatedDuration: i % 2 === 0 ? "20–30 seconds" : "30–45 seconds",
          })),
      } as SectionContent<K>;

    case "scripts": {
      const picked = rot(conceptBank, s).slice(0, 3);
      return {
        scripts: picked.map((cc, i) => ({
          title: `Script ${i + 1}: ${cc.title}`,
          basedOnConcept: cc.title,
          openingHook: hooks[i],
          scenes: [
            {
              scene: "1. Hook (0–3s)",
              dialogue: hooks[i],
              voiceover: "",
              onScreenText: hooks[i].split(" ").slice(0, 6).join(" "),
              visualInstructions: "Face to camera or the problem moment, tight framing.",
              productPlacement: "Product in frame or teased.",
            },
            {
              scene: "2. Context (3–10s)",
              dialogue: `So here's my situation: ${c.problems[0].toLowerCase()}.`,
              voiceover: "",
              onScreenText: c.problems[0],
              visualInstructions: "Show the everyday situation honestly.",
              productPlacement: "Not yet.",
            },
            {
              scene: "3. Product in use (10–25s)",
              dialogue: `This is ${c.product}. ${c.usps[0]}.`,
              voiceover: "",
              onScreenText: c.usps[0],
              visualInstructions: "Close-ups of the product being used, step by step.",
              productPlacement: "Hero: product in hand and in use.",
            },
            {
              scene: "4. Your honest take (25–35s)",
              dialogue: `What I actually noticed: [your genuine experience with ${c.benefits[0].toLowerCase()}].`,
              voiceover: "",
              onScreenText: "My honest take",
              visualInstructions: "Back to face; natural reaction.",
              productPlacement: "Product visible on the counter/desk.",
            },
          ],
          closingCta: /conversion|app/i.test(c.objective) ? `Link's in my bio if you want to try ${c.product}.` : `If you've got the same problem, check out ${c.product}.`,
        })),
        alternativeHooks: hooks.slice(3, 8),
      } as SectionContent<K>;
    }

    case "shotList":
      return {
        shots: [
          { shot: "1", type: "Opening shot", description: script ? `Deliver the hook to camera: "${script.openingHook}"` : "Hook delivered to camera, or the problem happening.", framing: "Medium close-up, 9:16", notes: "First frame must be interesting without sound." },
          { shot: "2", type: "Product close-up", description: `${c.product} packaging and logo, turned slowly in hand.`, framing: "Close-up, shallow depth if possible", notes: "Wipe fingerprints; avoid glare." },
          { shot: "3", type: "Product demonstration", description: `Using ${c.product} step by step.`, framing: "Over-the-shoulder or top-down", notes: "Show it actually working; no fake results." },
          { shot: "4", type: "Lifestyle footage", description: "Product in a natural setting from daily life.", framing: "Wide to medium", notes: "Real environment, natural light." },
          { shot: "5", type: "Reaction shot", description: "Genuine reaction after using it.", framing: "Close-up on face", notes: "Don't script the reaction." },
          { shot: "6", type: "Supporting footage", description: "Detail shots: texture, features, packaging contents.", framing: "Macro/close-up", notes: "2–3 seconds each; extra coverage helps editing." },
          { shot: "7", type: "Final CTA", description: script ? `Product held next to face while saying: "${script.closingCta}"` : "Product held next to face while delivering the CTA.", framing: "Medium close-up", notes: "Leave 1 second of hold at the end for text overlay." },
        ],
        equipmentTips: ["Phone rear camera, 4K/30fps if available", "Window light facing you", "Clip-on mic or quiet room", "Clean lens before every take"],
      } as SectionContent<K>;

    case "deliverables": {
      const wanted = input.config.deliverables.length ? input.config.deliverables : ["Short-form vertical video (15–30s)"];
      return {
        items: wanted.map((d) => ({
          deliverable: d,
          quantity: /hook/i.test(d) ? "3 variations" : "1 per creator",
          duration: /long/i.test(d) ? "2–5 minutes" : /30–60/.test(d) ? "30–60 seconds" : /photo/i.test(d) ? "n/a" : "15–30 seconds",
          aspectRatio: /long/i.test(d) ? "16:9" : /photo/i.test(d) ? "4:5 and 9:16" : "9:16",
          resolution: /photo/i.test(d) ? "At least 2160px on the long edge" : "1080×1920 minimum (4K preferred)",
          fileFormat: /photo/i.test(d) ? "JPG or PNG" : "MP4 or MOV (H.264/HEVC)",
        })),
        captionsRequired: "Yes: burned-in captions on the final cut plus a clean version without text.",
        rawFootageRequired: wanted.some((d) => /raw/i.test(d)) ? "Yes: all usable takes, unedited." : "Not required unless requested.",
        revisionsIncluded: "Up to 2 rounds of reasonable revisions per deliverable.",
        submissionMethod: "Upload through UGC Market (or the shared folder link provided at selection).",
        usageRights: {
          ownership: "Creator keeps ownership of original footage.",
          license: `${c.brandName} receives a non-exclusive license to use the delivered content.`,
          permittedPlatforms: `${c.platforms.join(", ")}, brand website and email.`,
          duration: "12 months from delivery (extendable by agreement).",
          geography: input.audience.geography || "Worldwide",
          paidAdvertising: "Allowed as paid ads (incl. whitelisting/Spark Ads) only if agreed in writing; otherwise organic use.",
          editingRights: "Brand may trim, caption and resize; no changes that alter what the creator said.",
          exclusivity: "No category exclusivity unless separately agreed and compensated.",
          attribution: "Credit the creator's handle when reposting organically.",
        },
      } as SectionContent<K>;
    }

    case "marketing": {
      const comp = [input.config.compensationType, input.config.compensationNotes].filter(Boolean).join(": ") || "Compensation listed on the campaign";
      const title = input.config.name || `${c.product} creator campaign`;
      return {
        campaignTitle: title,
        thumbnailConcept: `${c.product} centered on a clean ${brand.name ? "brand-colored" : "neutral"} background, a phone mid-recording beside it, headline "${c.creators} creators wanted".`,
        marketplaceDescription: `${c.brandName} is looking for ${c.creators} creators to make ${c.objective.toLowerCase()} videos about ${c.product}. ${comp}. Platforms: ${c.platforms.join(", ")}. Apply by ${appDeadline}.`,
        creatorRecruitmentPost: `Creators! ${c.brandName} is casting ${c.creators} UGC creators for ${c.product}.\n\nWhat: ${c.objective.toLowerCase()} videos for ${c.platforms.join(" / ")}\nPay: ${comp}\nApply by: ${appDeadline}\n\nFollower count isn't the deciding factor; show us your best demo or review work.`,
        socialAnnouncement: `We're partnering with creators to show ${c.product} the way real people use it. Want in? Applications are open until ${appDeadline}.`,
        emailInvitation: {
          subject: `Paid creator opportunity: ${c.product}`,
          body: `Hi {first_name},\n\nWe loved your content and think you'd be a great fit for our ${c.product} campaign.\n\nWhat we need: ${c.objective.toLowerCase()} videos for ${c.platforms.join(", ")}.\nCompensation: ${comp}.\nDeadline to apply: ${appDeadline}.\n\nThe full brief, deliverables and usage terms are in the campaign listing. Reply here with any questions.\n\nThanks,\n${c.brandName}`,
        },
        creatorFaq: [
          { question: "Do I need a big following?", answer: "No. We select on content quality and fit, not follower count." },
          { question: "Do I keep my footage?", answer: "Yes. You keep ownership; the brand gets a license for the uses listed in the deliverables." },
          { question: "Will this be used in ads?", answer: "Only if paid-ad usage is agreed in writing as part of your offer." },
          { question: "How do I disclose the partnership?", answer: disclosure },
          { question: "How many revisions are there?", answer: "Up to 2 rounds of reasonable revisions per deliverable." },
        ],
      } as SectionContent<K>;
    }

    case "admin":
      return {
        timeline: [
          { phase: "Recruiting", dates: `Now → ${appDeadline}`, owner: "Brand" },
          { phase: "Selection and shipping", dates: "5 days after applications close", owner: "Brand" },
          { phase: "Production", dates: `Until ${subDeadline}`, owner: "Creators" },
          { phase: "Review and revisions", dates: "3–5 days after submission", owner: "Brand + creators" },
          { phase: "Completion and payment", dates: "Within 7 days of approval", owner: "Brand" },
        ],
        creatorChecklist: ["Read the full brief", "Confirm product received", "Use the product before filming", "Film all shots on the shot list", "Add the required disclosure"],
        submissionChecklist: ["Correct aspect ratio and length", "Captions burned in + clean version", "Product clearly shown", "Mandatory talking points covered", "No prohibited claims", "Licensed/original audio only"],
        approvalCriteria: ["Hook in the first 2 seconds", "Product shown in real use", "All talking points covered accurately", "Disclosure present", "Meets technical specs"],
        revisionCriteria: ["Factual inaccuracies about the product", "Missing disclosure", "Technical issues (audio, focus, framing)", "Missing required shots or talking points"],
        completionChecklist: ["All deliverables approved", "Usage-rights terms recorded", "Payment or gifting fulfilled", "Final files archived in the asset library"],
      } as SectionContent<K>;

    case "quality":
      return {
        scores: [
          { criterion: "Clarity", score: 8, explanation: "One core message and a single CTA per script." },
          { criterion: "Creative differentiation", score: 6, explanation: "Concepts use proven formats; add a brand-specific twist to stand out." },
          { criterion: "Audience relevance", score: input.audience.problems ? 8 : 6, explanation: input.audience.problems ? "Hooks name the audience's stated problems." : "Add audience problems in the wizard for sharper hooks." },
          { criterion: "Hook strength", score: 7, explanation: "Hooks are specific and first-person; test several per creator." },
          { criterion: "Product integration", score: 8, explanation: "Product appears in use, not just held." },
          { criterion: "CTA clarity", score: 8, explanation: "Each script ends with one action." },
          { criterion: "Brief completeness", score: input.product.benefits && input.product.usps ? 8 : 6, explanation: "Completeness depends on benefits and USPs supplied; fill both for stronger talking points." },
          { criterion: "Production feasibility", score: 9, explanation: "Everything can be shot on a phone at home." },
        ],
        complianceFlags: [
          ...riskyClaims(input),
          ...(input.product.limitations
            ? [{ issue: "Product limitations stated", location: "Brief › prohibited claims", fix: "Confirm creators are told not to imply the limitation doesn't exist." }]
            : []),
        ],
        requiredDisclosures: [disclosure],
        summary: "Generated offline from templates. The compliance check only looked for common risky phrases in your product details, so have someone review every claim. Connect Claude for tailored concepts and a model-written quality review.",
      } as SectionContent<K>;
  }
  throw new Error(`unknown section ${key}`);
}

/* Offline compliance check: common risky phrases in the facts the brand typed in, which the scripts repeat. */

const RISKY: { why: string; re: RegExp; fix: string }[] = [
  { why: "Medical claim", re: /\b(cur(e|es|ed|ing)|heal(s|ed|ing)?|treat(s|ed|ing)?|diagnos\w+|prevent(s|ed|ing)?)\b/i, fix: "Remove it unless the product is approved to make this claim, or describe what the product is instead." },
  { why: "Promised result within a set time", re: /\b(after|within|in)\s+(just\s+|only\s+)?(\d+|one|two|three|four|five|six|seven|a few)\s+(hours?|days?|weeks?|months?|uses?)\b/i, fix: "Remove the timeline, or keep evidence that typical customers get this result." },
  { why: "Guarantee or absolute claim", re: /\b(guarantee[sd]?|risk[- ]free|100\s?%|miracle|permanent(ly)?|instant(ly)?)(?!\w)/i, fix: "Soften it, or state the exact terms and keep evidence." },
  { why: "Proof claim", re: /\b(clinically|scientifically|dermatologist|doctor)[- ](proven|tested|recommended|approved)\b/i, fix: "Keep the study or approval on file before anyone says this on camera." },
  { why: "Money or weight-loss claim", re: /\b(lose|lost|earn|make|save)\s+(up to\s+)?(\$\s?\d|\d+\s?(lbs?|pounds|kg|kilos|dollars))/i, fix: "Keep evidence of typical results, or remove the number." },
];

function riskyClaims(input: CampaignInput) {
  const fields: [string, string][] = [
    ["Product › benefits", input.product.benefits],
    ["Product › unique selling propositions", input.product.usps],
    ["Product › description", input.product.description],
  ];
  return fields.flatMap(([location, text]) =>
    text
      .split(/\n|(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .flatMap((s) => {
        const hits = RISKY.filter((r) => r.re.test(s));
        return hits.length ? [{ issue: `${hits.map((h) => h.why).join("; ")}: "${s.slice(0, 120)}"`, location, fix: hits.map((h) => h.fix).join(" ") }] : [];
      }),
  );
}

/* Heuristic offline transforms */

function mapStrings(v: unknown, f: (s: string) => string): unknown {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, f));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapStrings(x, f)]));
  return v;
}

export function mockSimplify<T>(content: T): T {
  return mapStrings(content, (s) => {
    const first = s.split(/(?<=[.!?])\s+/)[0];
    return first.length < s.length ? first : s;
  }) as T;
}

export function mockExpand<T>(content: T): T {
  return mapStrings(content, (s) =>
    s.length > 40 && /[.!?]$/.test(s) ? `${s} Keep it specific and show it on camera rather than describing it.` : s,
  ) as T;
}
