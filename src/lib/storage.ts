import crypto from "node:crypto";
import { createReadStream, createWriteStream, openAsBlob } from "node:fs";
import { copyFile, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Where finished videos, creator deliveries and product images live.
 *
 * Files are always written to local disk first. With S3_BUCKET, S3_ACCESS_KEY_ID and
 * S3_SECRET_ACCESS_KEY set, they are then moved to that S3-compatible bucket (AWS, R2, Supabase,
 * Railway, MinIO). Reads try the disk first, so files saved before the bucket was set up keep working.
 * The bucket stays private: the app's own routes check access and stream the bytes.
 */

export type Stored = { key: string; local: string };

function config() {
  const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = process.env;
  if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
  const region = process.env.S3_REGION || (process.env.S3_ENDPOINT ? "auto" : "us-east-1");
  const endpoint = (process.env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`).replace(/\/$/, "");
  return { bucket: S3_BUCKET, id: S3_ACCESS_KEY_ID, secret: S3_SECRET_ACCESS_KEY, region, endpoint };
}

export const bucketEnabled = () => config() !== null;

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const hmac = (k: crypto.BinaryLike, s: string) => crypto.createHmac("sha256", k).update(s).digest();
const uriEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** One path-style S3 request, signed with AWS Signature V4. The body itself is not signed (TLS protects it). */
async function s3(method: "GET" | "PUT" | "DELETE", key: string, opts: { body?: Blob; range?: string; type?: string; signal?: AbortSignal } = {}) {
  const c = config();
  if (!c) throw new Error("No storage bucket is configured");
  const url = new URL(`${c.endpoint}/${[c.bucket, ...key.split("/")].map(uriEncode).join("/")}`);
  const now = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = now.slice(0, 8);
  const signed: Record<string, string> = { host: url.host, "x-amz-content-sha256": "UNSIGNED-PAYLOAD", "x-amz-date": now };
  const names = Object.keys(signed).sort();
  const canonical = [method, url.pathname, "", ...names.map((n) => `${n}:${signed[n]}`), "", names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
  const scope = `${day}/${c.region}/s3/aws4_request`;
  const signingKey = ["s3", "aws4_request"].reduce<Buffer>((k, part) => hmac(k, part), hmac(hmac(`AWS4${c.secret}`, day), c.region));
  const signature = hmac(signingKey, ["AWS4-HMAC-SHA256", now, scope, sha256(canonical)].join("\n")).toString("hex");
  return fetch(url, {
    method,
    body: opts.body,
    signal: opts.signal,
    headers: {
      "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
      "x-amz-date": now,
      Authorization: `AWS4-HMAC-SHA256 Credential=${c.id}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
      ...(opts.type ? { "Content-Type": opts.type } : {}),
      ...(opts.range ? { Range: opts.range } : {}),
    },
  });
}

/** Move a file that was just written to disk into the bucket. Without a bucket it stays on disk. Throws if the upload fails; the local file is kept. */
export async function moveToBucket(f: Stored, contentType: string): Promise<void> {
  if (!bucketEnabled()) return;
  const res = await s3("PUT", f.key, { body: await openAsBlob(f.local), type: contentType });
  if (!res.ok) throw new Error(`Storage upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  await res.body?.cancel();
  await rm(f.local, { force: true });
}

/** Copy a stored file to a local path. False when it doesn't exist. */
export async function copyStoredTo(f: Stored, dest: string): Promise<boolean> {
  if (await copyFile(f.local, dest).then(() => true, () => false)) return true;
  if (!bucketEnabled()) return false;
  const res = await s3("GET", f.key);
  if (!res.ok || !res.body) return false;
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(dest));
  return true;
}

export async function deleteStored(f: Stored): Promise<void> {
  await rm(f.local, { force: true });
  if (!bucketEnabled()) return;
  const res = await s3("DELETE", f.key);
  if (!res.ok && res.status !== 404) throw new Error(`Storage delete failed (${res.status})`);
}

/** Stream a stored file, from disk or the bucket, with Range support so players can seek. The caller checks access. */
export async function serveStored(req: Request, f: Stored, headers: Record<string, string>): Promise<Response> {
  const base: Record<string, string> = { "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", ...headers };
  const missing = () => Response.json({ error: "File not found" }, { status: 404 });
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  const range = m && (m[1] || m[2]) ? m : null;

  const size = await stat(f.local).then((s) => s.size, () => -1);
  if (size < 0) {
    if (!bucketEnabled()) return missing();
    const res = await s3("GET", f.key, { range: range?.[0], signal: req.signal });
    if (res.status !== 200 && res.status !== 206 && res.status !== 416) {
      await res.body?.cancel();
      if (res.status === 404) return missing();
      console.error("[storage] read failed", res.status, f.key);
      return Response.json({ error: "Storage is unavailable. Try again shortly." }, { status: 502 });
    }
    for (const h of ["content-length", "content-range"]) {
      const v = res.headers.get(h);
      if (v && !(res.status === 416 && h === "content-length")) base[h] = v;
    }
    if (res.status === 416) {
      await res.body?.cancel();
      return new Response(null, { status: 416, headers: base });
    }
    return new Response(res.body, { status: res.status, headers: base });
  }

  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = Math.min(range[1] && range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const part = Readable.toWeb(createReadStream(f.local, { start, end })) as ReadableStream;
    return new Response(part, { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(Readable.toWeb(createReadStream(f.local)) as ReadableStream, { headers: { ...base, "Content-Length": String(size) } });
}
