import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { NewCampaignButton } from "@/components/NewCampaignActions";

export const metadata = { title: "Create a campaign" };

export default async function NewCampaign() {
  const ctx = await requireCtx();
  const templates = await db.campaignTemplate.findMany({ where: { organizationId: ctx.org.id, kind: "campaign" }, orderBy: { createdAt: "desc" } });
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Create a campaign</h1>
      <p className="mt-1 text-muted">Two ways in. Your progress saves as you go.</p>
      <div className="card mt-8 flex flex-wrap items-center justify-between gap-4 border-accent/40 p-6">
        <div className="max-w-md">
          <p className="eyebrow text-accent">Fastest</p>
          <h2 className="mt-1 font-semibold">Studio: straight to videos</h2>
          <p className="mt-1 text-sm text-muted">
            Name the campaign, choose an influencer, upload your product, then prompt UGC videos from ready-made templates.
          </p>
        </div>
        <NewCampaignButton mode="studio" label="Open the Studio" className="btn btn-accent px-5 py-2.5" />
      </div>
      <div className="card mt-4 flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="max-w-md">
          <h2 className="font-semibold">Full campaign package</h2>
          <p className="mt-1 text-sm text-muted">
            Six short steps, then the AI writes the strategy, brief, concepts, scripts, shot list and recruitment kit. Prefilled with your brand profile.
          </p>
        </div>
        <NewCampaignButton label="Start the wizard" className="btn btn-primary px-5 py-2.5" />
      </div>
      {templates.length > 0 && (
        <div className="mt-10">
          <h2 className="font-semibold">Or start from a template</h2>
          <p className="text-sm text-muted">Copies the template&apos;s inputs and sections into a new campaign. The template stays unchanged.</p>
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-surface">
            {templates.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <span className="font-medium">{t.name}</span>
                <NewCampaignButton templateId={t.id} label="Use template" className="btn btn-sm" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
