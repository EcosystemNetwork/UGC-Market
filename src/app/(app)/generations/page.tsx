import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { toGenerationView } from "@/lib/generations";
import { GenerationsLibrary } from "@/components/GenerationsLibrary";

export const metadata = { title: "My generations" };

const PAGE = 30;

export default async function Generations() {
  const ctx = await requireCtx();
  const where = { userId: ctx.user.id, organizationId: ctx.org.id, deletedAt: null };
  const [rows, counts] = await Promise.all([
    db.generation.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE + 1,
      include: { campaign: { select: { name: true } }, job: { select: { status: true, progress: true, errorMessage: true } } },
    }),
    db.generation.groupBy({ by: ["kind"], where, _count: true }),
  ]);
  const page = rows.slice(0, PAGE);
  return (
    <div className="px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">My generations</h1>
      <p className="mt-1 text-sm text-muted">Everything you&apos;ve generated: campaign runs, section rewrites and videos, kept even after you change the campaign.</p>
      <GenerationsLibrary
        initial={page.map(toGenerationView)}
        initialCursor={rows.length > PAGE ? page[page.length - 1].id : null}
        counts={Object.fromEntries(counts.map((c) => [c.kind, c._count]))}
      />
    </div>
  );
}
