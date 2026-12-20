import { describe, expect, it } from "vitest";
import { claimIssues } from "@/lib/video/compose";

describe("AI presenter claims", () => {
  it.each(["What I actually noticed:", "I really noticed a change", "I've just used it", "My honest take", "I noticed it"])("blocks %s", (line) => {
    expect(claimIssues(line, "").length).toBeGreaterThan(0);
  });
  it.each(["Here's what it does", "People reach for this when they travel", "Take it anywhere"])("allows %s", (line) => {
    expect(claimIssues(line, "")).toEqual([]);
  });
});
