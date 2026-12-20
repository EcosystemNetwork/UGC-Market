import { db } from "./db";
import type { BrandProfileValues } from "@/components/BrandProfileForm";

export async function brandProfileValues(organizationId: string): Promise<BrandProfileValues> {
  const org = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, include: { brandProfile: true } });
  const bp = org.brandProfile;
  return {
    businessName: org.name,
    website: org.website ?? "",
    industry: org.industry ?? "",
    description: bp?.description ?? "",
    logo: org.logo ?? "",
    brandColors: org.brandColors ?? "",
    audience: bp?.audience ?? "",
    platforms: Array.isArray(bp?.platforms) ? (bp.platforms as string[]) : [],
    location: bp?.location ?? "",
    typicalBudget: bp?.typicalBudget ?? "",
    products: bp?.products ?? "",
    materials: bp?.materials ?? "",
    guidelines: org.brandGuidelines ?? "",
    competitors: bp?.competitors ?? "",
    socialLinks: bp?.socialLinks ?? "",
  };
}
