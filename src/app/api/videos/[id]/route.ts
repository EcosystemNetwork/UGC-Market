import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { db } from "@/lib/db";
import { apiCtx, err } from "@/lib/http";
import { videoPath, type VideoOutput } from "@/lib/video/pipeline";

/** Stream a finished video to members of its organization. Supports Range for seeking. */
export async function GET(req: Request, { params }: RouteContext<"/api/videos/[id]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const job = await db.aIJob.findFirst({ where: { id, organizationId: ctx.org.id, jobType: "video", status: "succeeded" } });
  const rel = (job?.outputData as VideoOutput | undefined)?.file;
  const file = rel ? videoPath(rel) : null;
  if (!file) return err("Video not found", 404);
  const size = await stat(file).then((s) => s.size).catch(() => -1);
  if (size < 0) return err("Video file is missing", 404);

  const name = `${((job!.outputData as VideoOutput).scriptTitle || "ugc-video").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "ugc-video"}.mp4`;
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "Content-Disposition": `${new URL(req.url).searchParams.has("download") ? "attachment" : "inline"}; filename="${name}"`,
  };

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
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...headers, "Content-Length": String(size) } });
}
