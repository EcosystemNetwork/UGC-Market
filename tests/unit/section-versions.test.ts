import { describe, expect, it } from "vitest";
import { SECTION_SCHEMA_VERSION, upgradeContent } from "@/lib/section-versions";

describe("upgradeContent", () => {
  const migrations = {
    1: { brief: (c: unknown) => ({ ...(c as object), two: true }) },
    2: { brief: (c: unknown) => ({ ...(c as object), three: true }), scripts: () => ({ scripts: [] }) },
  };

  it("runs each step from the stored version to the current one", () => {
    expect(upgradeContent("brief", { a: 1 }, 1, 3, migrations)).toEqual({ a: 1, two: true, three: true });
    expect(upgradeContent("brief", { a: 1 }, 2, 3, migrations)).toEqual({ a: 1, three: true });
  });

  it("leaves current content and unaffected sections alone", () => {
    const c = { a: 1 };
    expect(upgradeContent("brief", c, 3, 3, migrations)).toBe(c);
    expect(upgradeContent("admin", c, 1, 3, migrations)).toBe(c);
    expect(upgradeContent("brief", c, SECTION_SCHEMA_VERSION)).toBe(c);
  });
});
