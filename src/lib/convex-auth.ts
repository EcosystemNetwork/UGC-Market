import "server-only";
import { importJWK, SignJWT, type JWK } from "jose";
import { canEdit, type Ctx } from "./auth";

// Must match convex/auth.config.ts.
const ISSUER = "https://ugc-market.app/convex";
const AUDIENCE = "ugc-market-convex";

/** The Convex deployment's address, or null when Convex isn't set up and the app falls back to polling. */
export function convexUrl(): string | null {
  return process.env.CONVEX_AUTH_PRIVATE_KEY ? process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL || null : null;
}

async function sign(subject: string, claims: Record<string, unknown>, ttl: string) {
  const jwk = JSON.parse(Buffer.from(process.env.CONVEX_AUTH_PRIVATE_KEY!, "base64").toString()) as JWK;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: jwk.kid })
    .setSubject(subject)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(await importJWK(jwk, "ES256"));
}

/** A browser token: what this person may see is fixed by the claims, not by anything the browser sends. */
export const memberToken = (ctx: Ctx) => sign(ctx.user.id, { orgId: ctx.org.id, canEdit: canEdit(ctx) }, "10m");

/** The app server's own token, for writing live copies. Never send it to a browser. */
export const serviceToken = () => sign("server", { service: true }, "10m");
