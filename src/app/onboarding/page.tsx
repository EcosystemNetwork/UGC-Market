import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { brandProfileValues } from "@/lib/brand";
import { Logo } from "@/components/Logo";
import { BrandProfileForm } from "@/components/BrandProfileForm";

export const metadata = { title: "Set up your brand" };

export default async function Onboarding() {
  const ctx = await requireCtx({ allowUnonboarded: true });
  if (ctx.onboarded) redirect("/dashboard");
  const initial = await brandProfileValues(ctx.org.id);
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-12">
      <Logo />
      <p className="eyebrow mt-10">Step 1 of 2 · Brand profile</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Tell us about {ctx.org.name}</h1>
      <p className="mt-2 text-muted">We use this to tailor every campaign. You can change it later in Settings.</p>
      <div className="mt-10">
        <BrandProfileForm initial={initial} next="/campaigns/new" submitLabel="Save and create my first campaign" />
      </div>
    </main>
  );
}
