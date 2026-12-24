// Creates the key pair that lets Convex trust this app's logins.
//   npm run convex:setup            local or dev deployment; private key goes to .env.local
//   npm run convex:setup -- --prod  production; prints the private key for the host's settings
// The public half is stored in the Convex deployment. Safe to repeat: the old key simply stops working.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { exportJWK, generateKeyPair } from "jose";

const prod = process.argv.includes("--prod");
const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
const kid = `ugc-${Date.now()}`;
const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" }] };
const uri = `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify(jwks)).toString("base64")}`;
const secret = Buffer.from(JSON.stringify({ ...(await exportJWK(privateKey)), kid, alg: "ES256" })).toString("base64");

execFileSync("npx", ["convex", "env", "set", ...(prod ? ["--prod"] : []), "CONVEX_AUTH_JWKS", uri], { stdio: "inherit" });

if (prod) {
  console.log(`\nSet this on the app's host (keep it secret):\nCONVEX_AUTH_PRIVATE_KEY=${secret}`);
} else {
  const file = ".env.local";
  const rest = (existsSync(file) ? readFileSync(file, "utf8") : "").split("\n").filter((l) => !l.startsWith("CONVEX_AUTH_PRIVATE_KEY="));
  writeFileSync(file, `${rest.join("\n").trimEnd()}\nCONVEX_AUTH_PRIVATE_KEY=${secret}\n`, { mode: 0o600 });
  console.log("Saved CONVEX_AUTH_PRIVATE_KEY to .env.local. Restart the app to use it.");
}
