import { readFile } from "node:fs/promises";
import { apiCtx, err } from "@/lib/http";
import { CONTENT_TYPES, uploadPath } from "@/lib/uploads";

/** Serve an uploaded product image to members of the organization that uploaded it. */
export async function GET(_req: Request, { params }: RouteContext<"/api/uploads/[file]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { file } = await params;
  const p = uploadPath(ctx.org.id, file);
  if (!p) return err("Not found", 404);
  const buf = await readFile(p).catch(() => null);
  if (!buf) return err("Not found", 404);
  const ext = file.split(".").pop()!;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=86400, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
