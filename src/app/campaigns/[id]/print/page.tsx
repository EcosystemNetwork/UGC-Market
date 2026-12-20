import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { normalizeInput, SECTION_META, SECTION_ORDER } from "@/lib/campaign-schema";
import { ContentView } from "@/components/StructuredContent";
import { PrintOnLoad } from "@/components/PrintOnLoad";
import { audit } from "@/lib/audit";

export const metadata = { title: "Export" };

/** Print-optimised document; the browser's "Save as PDF" produces the PDF export. */
export default async function PrintPage({ params }: PageProps<"/campaigns/[id]/print">) {
  const ctx = await requireCtx();
  const { id } = await params;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) notFound();
  const secs = await currentSections(c.id);
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.org.id } });
  const input = normalizeInput(c.input);
  await audit(ctx.org.id, ctx.user.id, "campaign.exported.pdf", "campaign", c.id);
  return (
    <main className="mx-auto max-w-3xl bg-white px-8 py-10 text-ink">
      <PrintOnLoad />
      <header className="border-b-2 border-ink pb-6">
        <p className="eyebrow">{org.name} · UGC campaign</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{c.name}</h1>
        <p className="mt-2 text-sm text-muted">
          {input.objectives.join(", ")} · {input.config.platforms.join(", ")} · Exported {new Date().toLocaleDateString()}
        </p>
      </header>
      <nav className="mt-6 text-sm">
        <p className="font-semibold">Contents</p>
        <ol className="mt-2 list-decimal pl-5 text-muted">
          {SECTION_ORDER.filter((k) => secs[k]).map((k) => <li key={k}>{SECTION_META[k].title}</li>)}
        </ol>
      </nav>
      {SECTION_ORDER.filter((k) => secs[k]).map((k) => (
        <section key={k} className="mt-12 break-before-page first-of-type:break-before-auto">
          <h2 className="mb-6 border-b border-line pb-2 text-2xl font-semibold">{SECTION_META[k].title}</h2>
          <ContentView value={secs[k]!.content} />
        </section>
      ))}
    </main>
  );
}
