import { notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { findCampaign } from "@/lib/campaigns";
import { currentSections } from "@/lib/sections";
import { normalizeInput } from "@/lib/campaign-schema";
import { getUsage } from "@/lib/plans";
import { providerLabel } from "@/lib/ai/provider";
import { CampaignWizard } from "@/components/CampaignWizard";

export const metadata = { title: "Campaign setup" };

export default async function Setup({ params, searchParams }: PageProps<"/campaigns/[id]/setup">) {
  const ctx = await requireCtx();
  const { id } = await params;
  const sp = await searchParams;
  const c = await findCampaign(ctx.org.id, id);
  if (!c) notFound();
  const secs = await currentSections(c.id);
  const usage = await getUsage(ctx.org.id);
  const stepParam = Number(Array.isArray(sp.step) ? sp.step[0] : sp.step);
  const step = stepParam >= 1 && stepParam <= 6 ? stepParam : c.wizardStep;
  return (
    <CampaignWizard
      campaignId={c.id}
      initial={normalizeInput(c.input)}
      initialStep={step}
      hasSections={Object.keys(secs).length > 0}
      providerLabel={providerLabel()}
      generationsLeft={usage.generationsLeft}
    />
  );
}
