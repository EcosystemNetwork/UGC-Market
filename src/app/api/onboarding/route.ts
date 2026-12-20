import { db } from "@/lib/db";
import { apiCtx, err, json, readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

type Body = {
  businessName?: string;
  website?: string;
  industry?: string;
  description?: string;
  logo?: string;
  brandColors?: string;
  audience?: string;
  platforms?: string[];
  location?: string;
  typicalBudget?: string;
  products?: string;
  materials?: string;
  guidelines?: string;
  competitors?: string;
  socialLinks?: string;
};

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function PUT(req: Request) {
  const ctx = await apiCtx({ write: true });
  if (ctx instanceof Response) return ctx;
  const b = await readJson<Body>(req);
  if (!b) return err("Invalid request");
  const platforms = Array.isArray(b.platforms) ? b.platforms.filter((p) => typeof p === "string") : [];
  const required: [string, string][] = [
    ["Business name", s(b.businessName)],
    ["Website", s(b.website)],
    ["Business category", s(b.industry)],
    ["Product or service description", s(b.description)],
    ["Target audience", s(b.audience)],
    ["Business location", s(b.location)],
    ["Preferred campaign budget", s(b.typicalBudget)],
  ];
  const missing = required.filter(([, v]) => !v).map(([k]) => k);
  if (!platforms.length) missing.push("Primary social platforms");
  if (missing.length) return err(`Please fill in: ${missing.join(", ")}.`);

  await db.organization.update({
    where: { id: ctx.org.id },
    data: {
      name: s(b.businessName),
      website: s(b.website),
      industry: s(b.industry),
      logo: s(b.logo) || null,
      brandColors: s(b.brandColors) || null,
      brandGuidelines: s(b.guidelines) || null,
    },
  });
  const profile = {
    description: s(b.description),
    audience: s(b.audience),
    platforms,
    location: s(b.location),
    typicalBudget: s(b.typicalBudget),
    products: s(b.products) || null,
    materials: s(b.materials) || null,
    competitors: s(b.competitors) || null,
    socialLinks: s(b.socialLinks) || null,
    completedAt: new Date(),
  };
  await db.brandProfile.upsert({
    where: { organizationId: ctx.org.id },
    create: { organizationId: ctx.org.id, ...profile },
    update: profile,
  });
  await audit(ctx.org.id, ctx.user.id, "brand_profile.saved", "organization", ctx.org.id);
  return json({ ok: true });
}
