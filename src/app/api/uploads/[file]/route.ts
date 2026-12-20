import { apiCtx, err } from "@/lib/http";
import { CONTENT_TYPES, uploadFile } from "@/lib/uploads";
import { serveStored } from "@/lib/storage";

/** Serve an uploaded product image to members of the organization that uploaded it. */
export async function GET(req: Request, { params }: RouteContext<"/api/uploads/[file]">) {
  const ctx = await apiCtx();
  if (ctx instanceof Response) return ctx;
  const { file } = await params;
  const stored = uploadFile(ctx.org.id, file);
  if (!stored) return err("Not found", 404);
  const ext = file.split(".").pop()!;
  return serveStored(req, stored, {
    "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
    "Cache-Control": "private, max-age=86400, immutable",
  });
}
