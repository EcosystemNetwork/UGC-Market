import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { db } from "./db";

const COOKIE = "ugc_session";
const MAX_AGE = 60 * 60 * 24 * 14;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set in production");
    return new TextEncoder().encode("dev-only-insecure-session-secret-change-me");
  }
  return new TextEncoder().encode(s);
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 11);
}
export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

async function sessionUserId(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export type Ctx = {
  user: { id: string; email: string; name: string };
  org: { id: string; name: string };
  permissions: string;
  onboarded: boolean;
};

/** Current user plus their active organization, or null. */
export async function getCtx(): Promise<Ctx | null> {
  const userId = await sessionUserId();
  if (!userId) return null;
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { memberships: { include: { organization: { include: { brandProfile: true } } }, take: 1 } },
  });
  const m = user?.memberships[0];
  if (!user || !m) return null;
  return {
    user: { id: user.id, email: user.email, name: user.name },
    org: { id: m.organization.id, name: m.organization.name },
    permissions: m.permissions,
    onboarded: Boolean(m.organization.brandProfile?.completedAt),
  };
}

/** For server components/pages: redirect to sign-in when there is no session. */
export async function requireCtx(opts: { allowUnonboarded?: boolean } = {}): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/signin");
  if (!opts.allowUnonboarded && !ctx.onboarded) redirect("/onboarding");
  return ctx;
}

export function canEdit(ctx: Ctx) {
  return ctx.permissions !== "viewer";
}

export type CreatorCtx = {
  user: { id: string; email: string; name: string };
  creator: { id: string; handle: string; displayName: string; payoutsEnabled: boolean };
};

/** The signed-in creator (role "creator" with a profile), or null. Marks them active at most once an hour. */
export async function getCreatorCtx(): Promise<CreatorCtx | null> {
  const userId = await sessionUserId();
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { id: userId }, include: { creatorProfile: true } });
  const p = user?.creatorProfile;
  if (!user || !p) return null;
  if (Date.now() - p.lastActiveAt.getTime() > 60 * 60 * 1000) {
    await db.creatorProfile.update({ where: { id: p.id }, data: { lastActiveAt: new Date() } });
  }
  return {
    user: { id: user.id, email: user.email, name: user.name },
    creator: { id: p.id, handle: p.handle, displayName: p.displayName, payoutsEnabled: p.payoutsEnabled },
  };
}

export async function requireCreator(): Promise<CreatorCtx> {
  const ctx = await getCreatorCtx();
  if (!ctx) redirect("/signin?as=creator");
  return ctx;
}

/** A platform admin (User.role "admin"): resolves marketplace disputes. Set with prisma/make-admin.ts. */
export async function getAdminCtx(): Promise<{ user: { id: string; email: string; name: string } } | null> {
  const userId = await sessionUserId();
  if (!userId) return null;
  const user = await db.user.findUnique({ where: { id: userId } });
  return user?.role === "admin" ? { user: { id: user.id, email: user.email, name: user.name } } : null;
}
