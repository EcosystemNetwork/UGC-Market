import { requireCtx } from "@/lib/auth";
import { brandProfileValues } from "@/lib/brand";
import { BrandProfileForm } from "@/components/BrandProfileForm";
import { AgentKeys } from "@/components/AgentKeys";

export const metadata = { title: "Brand settings" };

export default async function Settings() {
  const ctx = await requireCtx();
  const initial = await brandProfileValues(ctx.org.id);
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Brand settings</h1>
      <p className="mt-1 text-muted">New campaigns are prefilled from this profile and the AI uses it as context.</p>
      <div className="mt-8">
        <BrandProfileForm initial={initial} next="/settings" submitLabel="Save changes" />
      </div>
      {(ctx.permissions === "owner" || ctx.permissions === "admin") && <AgentKeys />}
    </div>
  );
}
