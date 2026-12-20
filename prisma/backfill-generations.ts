/**
 * Adds a Generation row for every AIJob made before the generations library existed.
 * Those jobs don't record who started them, so each row goes to the organization's owner.
 * Re-running skips jobs that already have a row.
 *
 * Run:  npx tsx --conditions=react-server prisma/backfill-generations.ts [--dry-run]
 * (--conditions=react-server lets the script load src/lib modules marked server-only.)
 */
import { db } from "../src/lib/db";
import { finishGeneration, startGeneration } from "../src/lib/generations";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const jobs = await db.aIJob.findMany({
    where: { generation: null },
    orderBy: { createdAt: "asc" },
    include: { organization: { select: { ownerId: true } } },
  });
  const owners = new Set((await db.user.findMany({ where: { id: { in: [...new Set(jobs.map((j) => j.organization.ownerId))] } }, select: { id: true } })).map((u) => u.id));
  let added = 0;
  let skipped = 0;
  for (const job of jobs) {
    if (!owners.has(job.organization.ownerId)) {
      skipped++;
      continue;
    }
    if (dryRun) {
      added++;
      continue;
    }
    await startGeneration(job, job.organization.ownerId);
    // Keep the original timestamp so the library sorts the way things happened.
    await db.generation.update({ where: { jobId: job.id }, data: { createdAt: job.createdAt } });
    await finishGeneration(job.id);
    added++;
  }
  console.log(`${dryRun ? "[dry run] would add" : "Added"} ${added} generation(s); skipped ${skipped} job(s) whose organization has no owner account.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
