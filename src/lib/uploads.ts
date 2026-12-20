import "server-only";
import path from "node:path";
import type { Stored } from "./storage";

/**
 * Product images, own-model images and signed consent files (PDF) brands upload. Stored on disk per organization:
 *   <UPLOAD_STORAGE_DIR>/<orgId>/<uuid>.<ext>
 * and referenced from campaign input as "/api/uploads/<uuid>.<ext>". The serving route only
 * ever looks in the requesting member's own organization folder, so refs can't cross tenants.
 */

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_PRODUCT_IMAGES = 8;
export const UPLOAD_PREFIX = "/api/uploads/";

const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|pdf)$/;

export const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", pdf: "application/pdf" };

export function uploadsRoot() {
  return path.resolve(process.env.UPLOAD_STORAGE_DIR || path.join(process.cwd(), "storage", "uploads"));
}

/** The file name in a ref like "/api/uploads/<uuid>.jpg", or null if it isn't one of ours. */
export function uploadName(ref: string): string | null {
  if (!ref.startsWith(UPLOAD_PREFIX)) return null;
  const name = ref.slice(UPLOAD_PREFIX.length);
  return NAME.test(name) ? name : null;
}

/** Absolute path of an upload inside an organization's folder, or null for anything invalid. */
export function uploadPath(orgId: string, name: string): string | null {
  if (!NAME.test(name) || !/^[\w-]+$/.test(orgId)) return null;
  const root = uploadsRoot();
  const p = path.resolve(root, orgId, name);
  return p.startsWith(root + path.sep) ? p : null;
}

/** Where an upload is stored (disk path and bucket key), or null for anything invalid. */
export function uploadFile(orgId: string, name: string): Stored | null {
  const local = uploadPath(orgId, name);
  return local ? { key: `uploads/${orgId}/${name}`, local } : null;
}

/** File extension from magic bytes (JPEG, PNG, GIF, WebP), or null. */
export function imageExt(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Product image list (uploads and https links) from the newline-separated input field. */
export function imageList(field: string): string[] {
  return field
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s) || uploadName(s));
}
