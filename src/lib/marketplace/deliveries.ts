import "server-only";
import crypto from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { moveToBucket, type Stored } from "@/lib/storage";

/**
 * Videos creators upload for a hire. Stored per application:
 *   <DELIVERY_STORAGE_DIR>/<applicationId>/<uuid>.<mp4|mov|webm>
 * referenced as "/api/deliveries/<applicationId>/<uuid>.<ext>". The serving route checks that the
 * viewer is the brand, the creator, or a platform admin.
 */

export const MAX_DELIVERY_BYTES = Number(process.env.MAX_DELIVERY_MB || 500) * 1024 * 1024;
export const DELIVERY_PREFIX = "/api/deliveries/";
const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|mov|webm)$/;
export const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

export function deliveriesRoot() {
  return path.resolve(process.env.DELIVERY_STORAGE_DIR || path.join(process.cwd(), "storage", "deliveries"));
}

export function deliveryPath(applicationId: string, name: string): string | null {
  if (!NAME.test(name) || !/^[\w-]+$/.test(applicationId)) return null;
  const root = deliveriesRoot();
  const p = path.resolve(root, applicationId, name);
  return p.startsWith(root + path.sep) ? p : null;
}

/** Where a delivery is stored (disk path and bucket key), or null for an invalid name. */
export function deliveryFile(applicationId: string, name: string): Stored | null {
  const local = deliveryPath(applicationId, name);
  return local ? { key: `deliveries/${applicationId}/${name}`, local } : null;
}

/** "/api/deliveries/<app>/<name>" → its parts, or null if it isn't a delivery ref. */
export function parseDeliveryRef(ref: string): { applicationId: string; name: string } | null {
  if (!ref.startsWith(DELIVERY_PREFIX)) return null;
  const [applicationId, name, ...rest] = ref.slice(DELIVERY_PREFIX.length).split("/");
  return applicationId && name && rest.length === 0 && deliveryPath(applicationId, name) ? { applicationId, name } : null;
}

/** Container type from the first bytes: ISO-BMFF (mp4/mov) or Matroska/WebM. */
export function videoExt(head: Buffer): string | null {
  if (head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp") {
    return head.subarray(8, 10).toString("latin1") === "qt" ? "mov" : "mp4";
  }
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return "webm";
  return null;
}

/**
 * Stream a request body to disk without buffering it in memory. Rejects bodies over the limit
 * and anything that isn't an MP4, MOV or WebM file.
 */
export async function saveDelivery(applicationId: string, body: ReadableStream<Uint8Array> | null): Promise<{ ref: string; bytes: number } | { error: string; status: number }> {
  if (!body) return { error: "Send the video file as the request body.", status: 400 };
  const dir = path.join(deliveriesRoot(), applicationId);
  if (!/^[\w-]+$/.test(applicationId)) return { error: "Bad application", status: 400 };
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.upload-${crypto.randomUUID()}`);
  const out = createWriteStream(tmp);
  let bytes = 0;
  let head = Buffer.alloc(0);
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > MAX_DELIVERY_BYTES) throw Object.assign(new Error(`The video is over ${Math.round(MAX_DELIVERY_BYTES / 1024 / 1024)} MB.`), { status: 413 });
      if (head.length < 16) head = Buffer.concat([head, Buffer.from(value.subarray(0, 16))]);
      if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
    }
    await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
    const ext = videoExt(head);
    if (!ext) throw Object.assign(new Error("Upload an MP4, MOV or WebM video."), { status: 415 });
    if (bytes === 0) throw Object.assign(new Error("The file is empty."), { status: 400 });
    const name = `${crypto.randomUUID()}.${ext}`;
    const file = deliveryFile(applicationId, name)!;
    await rename(tmp, file.local);
    try {
      await moveToBucket(file, VIDEO_TYPES[ext]);
    } catch (e) {
      console.error("[deliveries] upload to storage", e);
      await rm(file.local, { force: true });
      throw Object.assign(new Error("Couldn't store the video. Try again in a minute."), { status: 502 });
    }
    return { ref: `${DELIVERY_PREFIX}${applicationId}/${name}`, bytes };
  } catch (e) {
    out.destroy();
    await reader.cancel().catch(() => {});
    await rm(tmp, { force: true });
    return { error: (e as Error).message, status: (e as { status?: number }).status ?? 500 };
  }
}
