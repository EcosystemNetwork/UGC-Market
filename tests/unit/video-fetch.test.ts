import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { downloadImage, firstUrl, isImage } from "@/lib/video/fetch";

describe("image download guard", () => {
  it("recognises image bytes", () => {
    expect(isImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
    expect(isImage(Buffer.from("RIFF0000WEBPVP8 "))).toBe(true);
    expect(isImage(Buffer.from("<html><body>hi</body></html>"))).toBe(false);
  });

  it("refuses non-https and internal hosts without fetching", async () => {
    const dest = path.join(os.tmpdir(), `x-${Date.now()}`);
    expect(await downloadImage("http://example.com/a.jpg", dest)).toBe(false);
    expect(await downloadImage("https://127.0.0.1/a.jpg", dest)).toBe(false);
    expect(await downloadImage("https://localhost/a.jpg", dest)).toBe(false);
    expect(await downloadImage("file:///etc/passwd", dest)).toBe(false);
  });

  it("takes the first web URL from a list", () => {
    expect(firstUrl("notes\nhttps://a.com/x.png, https://b.com/y.png")).toBe("https://a.com/x.png");
    expect(firstUrl("")).toBeNull();
  });
});
