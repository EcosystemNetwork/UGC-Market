import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { getUsage } from "@/lib/plans";
import { SECTION_META, isSectionKey } from "@/lib/campaign-schema";
import { upgradeContent } from "@/lib/section-versions";
import { toMarkdown } from "@/lib/render";
import { CopyButton, DeleteTemplateButton, NewCampaignButton } from "@/components/NewCampaignActions";

export const metadata = { title: "Templates" };

export default async function Templates() {
  const ctx = await requireCtx();
  const [templates, usage] = await Promise.all([
    db.campaignTemplate.findMany({ where: { organizationId: ctx.org.id }, orderBy: { createdAt: "desc" } }),
    getUsage(ctx.org.id),
  ]);
  const campaigns = templates.filter((t) => t.kind === "campaign");
  const sections = templates.filter((t) => t.kind === "section");
  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Templates</h1>
      <p className="mt-1 text-muted">
        {templates.length} of {usage.limits.templates} on the {usage.limits.name} plan. Save a template from any campaign or section in its workspace.
      </p>

      <h2 className="mt-10 font-semibold">Campaign templates</h2>
      {campaigns.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None yet. Open a campaign and choose <em>Save as template</em>.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-surface">
          {campaigns.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="font-medium">{t.name}</p>
                <p className="text-xs text-muted">Saved {t.createdAt.toLocaleDateString()}</p>
              </div>
              <div className="flex gap-2">
                <NewCampaignButton templateId={t.id} label="Use template" className="btn btn-sm btn-primary" />
                <DeleteTemplateButton id={t.id} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-10 font-semibold">Section templates</h2>
      {sections.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None yet. Use <em>Save as template</em> on any section, e.g. a creator FAQ or usage-rights block you reuse.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {sections.map((t) => {
            const d = t.templateData as { sectionKey?: string; content?: unknown; schemaVersion?: number };
            const content = d.sectionKey && isSectionKey(d.sectionKey) ? upgradeContent(d.sectionKey, d.content, d.schemaVersion ?? 1) : d.content;
            const title = d.sectionKey && isSectionKey(d.sectionKey) ? SECTION_META[d.sectionKey].title : "Section";
            return (
              <li key={t.id} className="card p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{t.name}</p>
                    <p className="text-xs text-muted">{title} · saved {t.createdAt.toLocaleDateString()}</p>
                  </div>
                  <div className="flex gap-2">
                    <CopyButton text={`# ${title}\n\n${toMarkdown(content)}`} label="Copy as Markdown" />
                    <DeleteTemplateButton id={t.id} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
