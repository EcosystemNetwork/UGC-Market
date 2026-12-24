import type { AuthConfig } from "convex/server";

/**
 * The app has its own login. It signs short-lived ES256 tokens (src/lib/convex-auth.ts) and Convex checks
 * them against the public key in CONVEX_AUTH_JWKS. Both come from scripts/convex-setup.mjs.
 */
export default {
  providers: [
    {
      type: "customJwt",
      applicationID: "ugc-market-convex",
      issuer: "https://ugc-market.app/convex",
      jwks: process.env.CONVEX_AUTH_JWKS!,
      algorithm: "ES256",
    },
  ],
} satisfies AuthConfig;
