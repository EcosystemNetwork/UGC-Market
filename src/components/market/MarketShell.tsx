import { getCreatorCtx, getCtx } from "@/lib/auth";
import { SiteHeader } from "@/components/marketing/SiteHeader";
import { SiteFooter } from "@/components/marketing/SiteFooter";

/** Header and footer for the public marketplace pages; same chrome as the homepage. */
export async function MarketShell({ children }: { children: React.ReactNode }) {
  const [brand, creator] = await Promise.all([getCtx(), getCreatorCtx()]);
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader who={brand ? "brand" : creator ? "creator" : null} />
      <main id="main" className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}

/** Dark title band for a public page, matching the homepage hero. */
export function PageHero({ eyebrow, title, accent, children }: { eyebrow: string; title: string; accent?: string; children?: React.ReactNode }) {
  return (
    <section className="grain bg-night text-white">
      <div className="mx-auto max-w-7xl px-5 pb-14 pt-14 md:pt-20">
        <p className="eyebrow-dark">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-balance text-4xl font-semibold tracking-tight md:text-6xl">
          {title} {accent && <span className="display italic text-accent">{accent}</span>}
        </h1>
        {children && <div className="mt-5 max-w-2xl text-lg leading-relaxed text-white/65">{children}</div>}
      </div>
    </section>
  );
}
