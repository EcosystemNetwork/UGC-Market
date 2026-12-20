import { NextResponse } from "next/server";
import { getCtx, type Ctx, canEdit } from "./auth";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}
export function err(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** For route handlers. Returns ctx or an error response. */
export async function apiCtx(opts: { write?: boolean } = {}): Promise<Ctx | NextResponse> {
  const ctx = await getCtx();
  if (!ctx) return err("Not signed in", 401);
  if (opts.write && !canEdit(ctx)) return err("Your role can't make changes", 403);
  return ctx;
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

/** Turn a marketplace Result into a response: 200 with the payload, or the error and status. */
export function respond(r: { ok: true } | { ok: false; error: string; status: number }) {
  if (!r.ok) return err(r.error, r.status);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { ok, ...rest } = r as { ok: true } & Record<string, unknown>;
  return json({ ok: true, ...rest });
}

/** Absolute base URL for redirects (Stripe return URLs). APP_URL wins over the request's origin. */
export function baseUrl(req: Request) {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "");
}
