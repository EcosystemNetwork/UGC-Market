import "server-only";
import crypto from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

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
    await rename(tmp, path.join(dir, name));
    return { ref: `${DELIVERY_PREFIX}${applicationId}/${name}`, bytes };
  } catch (e) {
    out.destroy();
    await reader.cancel().catch(() => {});
    await rm(tmp, { force: true });
    return { error: (e as Error).message, status: (e as { status?: number }).status ?? 500 };
  }
}

/** Serve a file with Range support so browsers can seek in the player. */
export async function serveVideo(req: Request, file: string, contentType: string): Promise<Response> {
  const size = await stat(file).then((s) => s.size).catch(() => -1);
  if (size < 0) return Response.json({ error: "Video file is missing" }, { status: 404 });
  const headers: Record<string, string> = { "Content-Type": contentType, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "Content-Disposition": "inline" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : size - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { headers: { ...headers, "Content-Length": String(size) } });
}
