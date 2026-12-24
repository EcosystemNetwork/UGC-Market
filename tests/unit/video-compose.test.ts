import { describe, expect, it } from "vitest";
import { AdaptedScriptSchema, buildClipPrompt, findPlaceholders, mockAdapt, pickClipSeconds, wrapText, MAX_WORDS_PER_SHOT, type Script } from "@/lib/video/compose";

const script: Script = {
  title: "Morning reset",
  openingHook: "Stop scrolling if your mornings are chaos.",
  closingCta: "Tap the link to try it.",
  scenes: [
    { scene: "Hook", dialogue: "Stop scrolling if your mornings are chaos.", voiceover: "", onScreenText: "Morning chaos?", visualInstructions: "Kitchen, close-up", productPlacement: "" },
    { scene: "Proof", dialogue: "Honestly [your honest experience] and that's why I keep it on my counter.", voiceover: "", onScreenText: "", visualInstructions: "Holding product", productPlacement: "In hand" },
    { scene: "Demo", dialogue: "", voiceover: "It takes " + "very ".repeat(30) + "little time.", onScreenText: "", visualInstructions: "", productPlacement: "none" },
  ],
};

describe("video script composition", () => {
  it("picks the shortest clip that fits the spoken line", () => {
    expect(pickClipSeconds("Hi there")).toBe(4);
    expect(pickClipSeconds("one two three four five six seven eight nine ten eleven")).toBe(6);
    expect(pickClipSeconds("word ".repeat(40))).toBe(8);
  });

  it("finds creator placeholders", () => {
    expect(findPlaceholders("I love it [your honest experience] and [result]")).toEqual(["[your honest experience]", "[result]"]);
  });

  it("offline adaptation removes placeholders, caps line length and flags that claims need review", () => {
    const a = mockAdapt(script);
    expect(AdaptedScriptSchema.safeParse(a).success).toBe(true);
    expect(a.shots).toHaveLength(3);
    expect(a.shots[1].line).not.toContain("[");
    expect(a.shots[1].showProduct).toBe(true);
    expect(a.shots[2].showProduct).toBe(false);
    expect(a.shots[2].line.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS_PER_SHOT);
    expect(a.changes.join(" ")).toMatch(/placeholder/);
    expect(a.changes.join(" ")).toMatch(/Review every line/);
  });

  it("wraps captions and ellipsizes past the line limit", () => {
    expect(wrapText("one two three four", 9)).toBe("one two\nthree\nfour");
    expect(wrapText("a b c d e f", 1, 2)).toBe("a\nb…");
  });

  it("asks the video model for speech without captions and keeps quotes safe", () => {
    const p = buildClipPrompt({ look: "30s, curly hair", voice: "Warm. Catchphrases: \"Hey\"", style: "anime", styleLabel: "Anime", line: 'Say "hi"', visual: "Desk", showProduct: true, productName: "Glow Serum" });
    expect(p).toContain("anime style");
    expect(p).toContain(`says, clearly and in sync: "Say 'hi'"`);
    expect(p).toContain("Glow Serum");
    expect(p).toContain("No subtitles");
    expect(p).not.toContain("Catchphrases");
  });

  it("doesn't ask the video model to invent an app's screen or packaging", () => {
    const p = buildClipPrompt({ look: "30s", voice: null, style: "realistic", styleLabel: "Realistic", line: "Hi", visual: "", showProduct: true, productName: "SplitEasy", kind: "app" });
    expect(p).toContain("SplitEasy, an app");
    expect(p).toContain("screen facing away");
    expect(p).not.toContain("holds up a SplitEasy");
  });
});
