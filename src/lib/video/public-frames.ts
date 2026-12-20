import "server-only";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Pollo only accepts images it can download (no base64), so first frames are published at
 * /api/render-frames/<random name> while a render needs them, then deleted.
 * The 256-bit name is the only credential: never log it or derive it from a job id.
 */

const NAME = /^[0-9a-f]{64}\.jpg$/;
/** Longer than any clip can take; only reached when a restart skipped the normal delete. */
const MAX_AGE_MS = 60 * 60 * 1000;

function framesRoot() {
  return path.resolve(process.env.FRAME_STORAGE_DIR || path.join(process.cwd(), "storage", "render-frames"));
}

/** The https origin Pollo can reach this app on, or null when there isn't one (e.g. localhost). */
export function publicMediaBase(): string | null {
  try {
    const u = new URL(process.env.PUBLIC_MEDIA_URL || process.env.APP_URL || "");
    const local = u.hostname === "localhost" || u.hostname.endsWith(".local") || /^[\d.]+$/.test(u.hostname) || u.hostname.startsWith("[");
    return u.protocol === "https:" && !local ? u.origin : null;
  } catch {
    return null;
  }
}

/** Absolute path of a published frame, or null if the name is invalid, missing or expired. */
export async function framePath(name: string): Promise<string | null> {
  if (!NAME.test(name)) return null;
  const p = path.join(framesRoot(), name);
  const s = await stat(p).catch(() => null);
  return s && Date.now() - s.mtimeMs < MAX_AGE_MS ? p : null;
}

/** Publish a JPEG and return its public URL plus a function that takes it down. */
export async function publishFrame(file: string): Promise<{ url: string; remove: () => Promise<void> }> {
  const base = publicMediaBase();
  if (!base) throw new Error("Set PUBLIC_MEDIA_URL to a public https address for this app.");
  const root = framesRoot();
  await mkdir(root, { recursive: true });
  for (const old of await readdir(root)) {
    if (NAME.test(old) && !(await framePath(old))) await rm(path.join(root, old), { force: true });
  }
  const name = `${randomBytes(32).toString("hex")}.jpg`;
  const dest = path.join(root, name);
  await copyFile(file, dest);
  return { url: `${base}/api/render-frames/${name}`, remove: () => rm(dest, { force: true }).catch(() => {}) };
}
