import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { writeFile } from "node:fs/promises";

const MAX_BYTES = 12 * 1024 * 1024;

function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** JPEG, PNG, GIF or WebP by magic bytes. */
export function isImage(b: Buffer): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true;
  if (b.subarray(0, 4).toString("latin1") === "GIF8") return true;
  return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
}

/**
 * Download an image from a URL a brand typed in. Public https only (no internal hosts),
 * image content types only, size-capped. Returns false instead of throwing.
 */
export async function downloadImage(url: string, dest: string): Promise<boolean> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const addrs = await lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => privateAddress(a.address))) return false;
    const res = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    const type = res.headers.get("content-type") ?? "";
    // Some storage hosts (Firebase) serve images as application/octet-stream; the bytes are checked below.
    if (!res.ok || !(type.startsWith("image/") || type.startsWith("application/octet-stream"))) return false;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES || !isImage(buf)) return false;
    await writeFile(dest, buf);
    return true;
  } catch {
    return false;
  }
}

/** First http(s) URL in a newline/comma separated list. */
export function firstUrl(list: string): string | null {
  return list.split(/[\s,]+/).find((s) => /^https?:\/\//i.test(s)) ?? null;
}
