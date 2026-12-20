import { db } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { err, json, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { uniqueHandle } from "@/lib/marketplace/creators";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for") ?? "local";
  if (!rateLimit(`signup:${ip}`, 10, 60 * 60 * 1000).ok) return err("Too many sign-ups from this network. Try again later.", 429);
  const body = await readJson<{ name?: string; email?: string; password?: string; business?: string; as?: string }>(req);
  const name = body?.name?.trim();
  const email = body?.email?.trim().toLowerCase();
  const password = body?.password ?? "";
  const business = body?.business?.trim();
  const asCreator = body?.as === "creator";
  if (!name || !email || (!business && !asCreator)) return err(asCreator ? "Name and email are required." : "Name, email and business name are required.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("Enter a valid email address.");
  if (password.length < 8) return err("Use a password with at least 8 characters.");
  if (await db.user.findUnique({ where: { email } })) return err("An account with that email already exists. Sign in instead.", 409);

  // Creators get a public profile and no organization.
  if (asCreator) {
    const user = await db.user.create({
      data: {
        name,
        email,
        role: "creator",
        passwordHash: await hashPassword(password),
        creatorProfile: { create: { handle: await uniqueHandle(name), displayName: name, niches: [], platforms: [], languages: ["English"], portfolio: [] } },
      },
    });
    await createSession(user.id);
    return json({ ok: true, next: "/creator" });
  }

  const user = await db.user.create({ data: { name, email, passwordHash: await hashPassword(password) } });
  const org = await db.organization.create({
    data: {
      name: business!, // required above for brand sign-ups
      ownerId: user.id,
      members: { create: { userId: user.id, permissions: "owner" } },
      subscription: { create: { plan: "free" } },
    },
  });
  await audit(org.id, user.id, "account.created", "organization", org.id);
  await createSession(user.id);
  return json({ ok: true, next: "/onboarding" });
}
