import { describe, expect, it } from "vitest";
import { bookabilityProblems, filterRoster, missingStyles, recommendModels, type RosterModel } from "@/lib/models";
import { completeInput } from "../harness";

const ready = (...styles: string[]) => styles.map((style) => ({ style, status: "ready" }));

function model(over: Partial<RosterModel> = {}): RosterModel {
  return {
    id: over.name ?? "m",
    name: "Model",
    isCore: true,
    origin: "synthetic",
    consentRef: null,
    status: "active",
    ageRange: "25-34",
    niches: [],
    platforms: [],
    tone: [],
    languages: ["English"],
    styles: ready("realistic", "cartoon", "anime", "3d_animated"),
    ...over,
  };
}

describe("bookabilityProblems", () => {
  it("lets a core model be booked in a ready style even when other styles are missing", () => {
    const m = model();
    expect(missingStyles(m)).toEqual(["illustrated", "claymation", "pixel_art"]);
    expect(bookabilityProblems(m, "anime")).toEqual([]);
  });

  it("blocks styles that aren't ready, inactive models and real people without consent", () => {
    expect(bookabilityProblems(model(), "claymation")).toEqual(["Claymation style is not ready"]);
    expect(bookabilityProblems(model({ status: "paused" }))).toEqual(["Model is paused"]);
    expect(bookabilityProblems(model({ origin: "real_person" }))).toEqual(["Real-person likeness has no consent on file"]);
    expect(bookabilityProblems(model({ origin: "real_person", consentRef: "consent-1" }))).toEqual([]);
  });
});

describe("recommendModels", () => {
  const input = completeInput();
  input.product.category = "Sneakers";
  input.config.platforms = ["TikTok"];
  input.creative.styles = ["Lifestyle"];

  it("ranks niche, platform and tone fits first, with reasons", () => {
    const fit = model({ name: "Fit", niches: ["sneakers", "fashion"], platforms: ["TikTok"], tone: ["Lifestyle"] });
    const plain = model({ name: "Plain", niches: ["pets"], platforms: ["YouTube"] });
    const out = recommendModels([plain, fit], input);
    expect(out.map((r) => r.model.name)).toEqual(["Fit", "Plain"]);
    expect(out[0].reasons).toEqual(expect.arrayContaining(["Niche fit: sneakers", "Platforms: TikTok", "Tone: Lifestyle"]));
    expect(out[1].score).toBeLessThan(out[0].score);
  });

  it("ignores filler words when matching niches", () => {
    const sneakerInput = { ...input, product: { ...input.product, description: "A light sneaker for daily miles" } };
    const [r] = recommendModels([model({ niches: ["supplements for women"] })], sneakerInput);
    expect(r.reasons.some((x) => x.startsWith("Niche fit"))).toBe(false);
  });

  it("matches overlapping age ranges, not only identical strings", () => {
    const agedInput = { ...input, audience: { ...input.audience, ageRange: "25-40" } };
    const [young, older] = recommendModels([model({ name: "Young", ageRange: "18-24" }), model({ name: "Older", ageRange: "35-44" })], agedInput)
      .sort((a, b) => a.model.name.localeCompare(b.model.name))
      .reverse();
    expect(young.reasons).toEqual([]);
    expect(older.reasons).toEqual(["Age 35-44 overlaps the audience"]);
    const senior = recommendModels([model({ ageRange: "55+" })], { ...input, audience: { ...input.audience, ageRange: "60-70" } });
    expect(senior[0].reasons).toEqual(["Age 55+ overlaps the audience"]);
  });

  it("leaves out models that can't be booked and respects the limit", () => {
    const models = [model({ name: "A" }), model({ name: "B", status: "draft" }), model({ name: "C" })];
    expect(recommendModels(models, input).map((r) => r.model.name)).toEqual(["A", "C"]);
    expect(recommendModels(models, input, { limit: 1 })).toHaveLength(1);
  });
});

describe("filterRoster", () => {
  const ana = { ...model({ name: "Ana", niches: ["K-beauty"], platforms: ["YouTube"], tone: ["Casual"] }), bio: "Films in Seoul." };
  const bo = { ...model({ name: "Bo", ageRange: "55+", niches: ["home gym gear"], platforms: ["YouTube Shorts"], tone: ["Educational"] }), bio: "Retired coach." };
  const names = (f: Parameters<typeof filterRoster>[1]) => filterRoster([ana, bo], f).map((m) => m.name);

  it("returns everyone when no filter is set", () => {
    expect(names({})).toEqual(["Ana", "Bo"]);
    expect(names({ q: " ", platform: "", age: "", tone: "" })).toEqual(["Ana", "Bo"]);
  });

  it("searches name, bio and niches, requiring every word", () => {
    expect(names({ q: "BEAUTY seoul" })).toEqual(["Ana"]);
    expect(names({ q: "gym seoul" })).toEqual([]);
  });

  it("matches platform, age and tone exactly and combines them", () => {
    expect(names({ platform: "YouTube" })).toEqual(["Ana"]);
    expect(names({ age: "55+", tone: "Educational" })).toEqual(["Bo"]);
    expect(names({ age: "55+", tone: "Casual" })).toEqual([]);
  });
});
