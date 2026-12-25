import { describe, expect, it } from "vitest";
import {
  emptyInput,
  missingRequired,
  normalizeInput,
  SECTION_META,
  SECTION_ORDER,
  SECTION_SCHEMAS,
  shortLink,
} from "@/lib/campaign-schema";
import { mockSection } from "@/lib/ai/mock";
import { derivedColumns } from "@/lib/campaigns";
import { campaignMarkdown } from "@/lib/render";
import { describeInput } from "@/lib/ai/prompts";
import { completeInput } from "../harness";

const brand = { name: "Glow Labs", industry: "Skincare" };

describe("missingRequired (spec test 6)", () => {
  it("lists every required field on an empty input", () => {
    expect(missingRequired(emptyInput())).toEqual([
      "At least one campaign objective",
      "Product name",
      "Product description",
      "Audience (age range, demographics or personas)",
      "Campaign name",
      "At least one social platform",
      "Compensation type",
    ]);
  });

  it("is empty for a complete input", () => {
    expect(missingRequired(completeInput())).toEqual([]);
  });

  it("accepts any one audience field", () => {
    const i = completeInput((x) => {
      x.audience.ageRange = "";
      x.audience.demographics = "";
      x.audience.personas = "Busy parents";
    });
    expect(missingRequired(i)).toEqual([]);
  });

  it("treats whitespace as missing", () => {
    expect(missingRequired(completeInput((x) => (x.product.name = "   ")))).toEqual(["Product name"]);
  });
});

describe("normalizeInput", () => {
  it("returns the empty shape for junk", () => {
    expect(normalizeInput(null)).toEqual(emptyInput());
    expect(normalizeInput("x")).toEqual(emptyInput());
  });

  it("keeps known fields, drops unknown ones and wrong types", () => {
    const n = normalizeInput({
      objectives: ["Unboxing", 4],
      product: { name: "Serum", price: 34, injected: "x" },
      config: { platforms: "TikTok" },
      extra: true,
    });
    expect(n.objectives).toEqual(["Unboxing"]);
    expect(n.product.name).toBe("Serum");
    expect(n.product.price).toBe("");
    expect(n.product).not.toHaveProperty("injected");
    expect(n.config.platforms).toEqual([]);
    expect(n).not.toHaveProperty("extra");
  });

  it("round-trips a complete input", () => {
    const i = completeInput();
    expect(normalizeInput(JSON.parse(JSON.stringify(i)))).toEqual(i);
  });
});

describe("derivedColumns", () => {
  it("parses budget, creators and date-only deadlines at noon UTC", () => {
    const d = derivedColumns(completeInput());
    expect(d).toMatchObject({ name: "Serum launch", budget: 5000, creatorCount: 8 });
    expect(d.applicationDeadline?.toISOString()).toBe("2027-02-01T12:00:00.000Z");
  });

  it("falls back to the product name, then a placeholder", () => {
    expect(derivedColumns(completeInput((x) => (x.config.name = ""))).name).toBe("Calm Barrier Serum");
    expect(derivedColumns(emptyInput())).toMatchObject({ name: "Untitled campaign", budget: null, creatorCount: null, applicationDeadline: null });
  });
});

describe("offline generator output (spec tests 8 and 9, offline)", () => {
  const input = completeInput();

  it.each(SECTION_ORDER)("%s validates against its schema", (key) => {
    expect(SECTION_SCHEMAS[key].safeParse(mockSection(key, input, brand)).success).toBe(true);
  });

  it("produces 5 concepts, 3 scripts and 5 alternative hooks", () => {
    const concepts = SECTION_SCHEMAS.concepts.parse(mockSection("concepts", input, brand));
    const scripts = SECTION_SCHEMAS.scripts.parse(mockSection("scripts", input, brand));
    expect(concepts.concepts).toHaveLength(5);
    expect(scripts.scripts).toHaveLength(3);
    expect(scripts.alternativeHooks).toHaveLength(5);
  });

  it("varies output with the seed (regenerate / alternative)", () => {
    const a = mockSection("concepts", input, brand, { seed: 1 });
    const b = mockSection("concepts", input, brand, { seed: 2 });
    expect(a).not.toEqual(b);
  });

  it("rejects content that breaks the structure", () => {
    const bad = { ...mockSection("scripts", input, brand), scripts: "not a list" };
    expect(SECTION_SCHEMAS.scripts.safeParse(bad).success).toBe(false);
  });
});

describe("campaignMarkdown", () => {
  it("renders one titled section per generated section, in order", () => {
    const input = completeInput();
    const content = Object.fromEntries(SECTION_ORDER.map((k) => [k, mockSection(k, input, brand)]));
    const md = campaignMarkdown("Serum launch", content);
    expect(md.startsWith("# Serum launch")).toBe(true);
    const positions = SECTION_ORDER.map((k) => md.indexOf(`\n## ${SECTION_META[k].title}\n`));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("skips sections that don't exist yet", () => {
    const md = campaignMarkdown("Draft", { strategy: mockSection("strategy", completeInput(), brand) });
    expect(md).toContain("## Strategy");
    expect(md).not.toContain("## Scripts");
  });
});

describe("promoting an app or website", () => {
  it("needs a link, not a photo, and tells the writer it is digital", () => {
    const i = completeInput((d) => { d.product.kind = "website"; });
    expect(missingRequired(i)).toEqual(["Website link"]);
    i.product.website = "split easy";
    expect(missingRequired(i)).toEqual(["Website link"]);
    i.product.website = "spliteasy.com";
    expect(missingRequired(i)).toEqual([]);
    expect(describeInput(i, brand)).toContain("nothing physical to hold");
    expect(describeInput(completeInput(), brand)).not.toContain("nothing physical");
  });

  it("treats campaigns saved before the choice existed, and unknown values, as physical products", () => {
    expect(normalizeInput({ product: { name: "Serum" } }).product.kind).toBe("product");
    expect(normalizeInput({ product: { kind: "boat" } }).product.kind).toBe("product");
    expect(normalizeInput({ product: { kind: "app" } }).product.kind).toBe("app");
  });

  it("shortens links for the end card", () => {
    expect(shortLink("https://www.spliteasy.com/?utm=x")).toBe("spliteasy.com");
    expect(shortLink("spliteasy.com/start/")).toBe("spliteasy.com/start");
    expect(shortLink("https://spliteasy.com/a/very/long/path/that/never/fits")).toBe("spliteasy.com");
    expect(shortLink("https://apps.apple.com/us/app/spliteasy/id123")).toBe("Get it on the App Store");
    expect(shortLink("https://play.google.com/store/apps/details?id=x")).toBe("Get it on Google Play");
    for (const bad of ["", "https://", "spliteasy", "javascript:alert(1)"]) expect(shortLink(bad), bad).toBe("");
  });
});
