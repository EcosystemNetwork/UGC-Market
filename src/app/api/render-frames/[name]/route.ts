import { readFile } from "node:fs/promises";
import { err } from "@/lib/http";
import { framePath } from "@/lib/video/public-frames";

/** Public on purpose: the video model downloads first frames from here. Names are random and short-lived. */
export async function GET(_req: Request, { params }: RouteContext<"/api/render-frames/[name]">) {
  const { name } = await params;
  const file = await framePath(name);
  const buf = file ? await readFile(file).catch(() => null) : null;
  if (!buf) return err("Not found", 404);
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" },
  });
}
