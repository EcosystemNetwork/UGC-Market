/**
 * Seeds the 100-model core roster as PLACEHOLDERS: fictional synthetic personas,
 * status "draft", every style "pending" with no preview yet. Replace names, looks and
 * bios with the real curated roster, generate each style, then set status "active".
 *
 * Idempotent: upserts by coreRank, and adds any style rows a model is missing.
 * Run: npx tsx prisma/seed-core-models.ts
 */
import { PrismaClient } from "@prisma/client";
import { CORE_ROSTER_SIZE, MODEL_STYLE_KEYS } from "../src/lib/models";
import { CREATIVE_STYLES, PLATFORMS } from "../src/lib/campaign-schema";

const db = new PrismaClient();

const FIRST = ["Ava", "Leo", "Maya", "Noah", "Zara", "Kai", "Ivy", "Omar", "Luna", "Theo", "Nia", "Eli", "Rosa", "Finn", "Amara", "Jude", "Sana", "Milo", "Tess", "Ravi"];
const LAST = ["Hart", "Quinn", "Vale", "Reyes", "Okafor", "Lind", "Moreau", "Tanaka", "Silva", "Brooks"];
const NICHES = ["beauty", "skincare", "fitness", "food", "tech", "gaming", "fashion", "home", "parenting", "pets", "travel", "finance", "wellness", "outdoors", "apps"];
const AGES = ["18-24", "25-34", "35-44", "45-54", "55+"];
const LANGS = [["English"], ["English", "Spanish"], ["English", "French"], ["English", "Portuguese"], ["English", "Hindi"]];

const pick = <T,>(arr: readonly T[], i: number) => arr[i % arr.length];

async function main() {
  for (let rank = 1; rank <= CORE_ROSTER_SIZE; rank++) {
    const i = rank - 1;
    const name = `${pick(FIRST, i)} ${pick(LAST, Math.floor(i / FIRST.length) + i)}`;
    const slug = `core-${String(rank).padStart(3, "0")}`;
    const niches = [pick(NICHES, i), pick(NICHES, i + 5)];
    const data = {
      slug,
      name,
      isCore: true,
      origin: "synthetic",
      bio: `Placeholder core model #${rank}. Replace with the curated persona.`,
      ageRange: pick(AGES, i),
      look: "TBD",
      languages: pick(LANGS, i),
      niches,
      platforms: [pick(PLATFORMS, i), pick(PLATFORMS, i + 1)],
      tone: [pick(CREATIVE_STYLES, i), pick(CREATIVE_STYLES, i + 3)],
    };

    const model = await db.ugcModel.upsert({
      where: { coreRank: rank },
      create: { ...data, coreRank: rank, status: "draft" },
      update: {}, // never overwrite curated edits
    });

    for (const style of MODEL_STYLE_KEYS) {
      await db.ugcModelStyle.upsert({
        where: { modelId_style: { modelId: model.id, style } },
        create: { modelId: model.id, style, status: "pending", assets: [] },
        update: {},
      });
    }
  }
  const count = await db.ugcModel.count({ where: { isCore: true } });
  const styles = await db.ugcModelStyle.count({ where: { model: { isCore: true } } });
  console.log(`Core roster: ${count} models, ${styles} style rows (expected ${CORE_ROSTER_SIZE * MODEL_STYLE_KEYS.length}).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
