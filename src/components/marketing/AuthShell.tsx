import Link from "next/link";
import { getShowcase } from "@/lib/showcase";
import { BrandMark } from "./SiteHeader";

/** Split sign-in / sign-up layout: roster wall on the left, form on the right. */
export async function AuthShell({ title, subtitle, creator, children }: { title: string; subtitle: string; creator?: boolean; children: React.ReactNode }) {
  const { creators, total } = await getShowcase();
  const onSet = creators.filter((c) => c.rank >= 11);
  const wall = (onSet.length >= 6 ? onSet : creators).slice(0, 6);

  return (
    <main id="main" className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="grain relative hidden overflow-hidden bg-night p-12 text-white lg:flex lg:flex-col">
        <Link href="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight">
          <BrandMark />
          UGC Market
        </Link>
        <div className="relative mt-auto">
          {wall.length > 0 && (
            <ul aria-hidden className="mb-12 grid max-w-lg grid-cols-3 gap-3">
              {wall.map((c, i) => (
                <li key={c.slug} className={`overflow-hidden rounded-2xl ring-1 ring-white/10 ${i % 3 === 1 ? "translate-y-6" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store */}
                  <img src={c.portrait} alt="" className="aspect-[3/4] w-full object-cover object-top" />
                </li>
              ))}
            </ul>
          )}
          <p className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
            {creator ? (
              <>Paid briefs, <span className="display italic text-accent">funded before you film.</span></>
            ) : (
              <>{total || 100} creators, <span className="display italic text-accent">ready when you are.</span></>
            )}
          </p>
          <p className="mt-4 max-w-md text-white/60">
            {creator
              ? "Apply at the brand's price, deliver your video, and get paid from escrow when it's approved."
              : "Brief once and get finished, captioned, licensed UGC video ads back. Every AI creator is labelled as AI."}
          </p>
        </div>
      </aside>

      <div className="flex flex-col px-5 py-10 sm:px-10">
        <Link href="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight lg:hidden">
          <BrandMark inverted />
          UGC Market
        </Link>
        <div className="m-auto w-full max-w-sm py-12">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
        <p className="text-center text-xs text-muted">
          {creator ? (
            <>Hiring instead? <Link href="/signup" className="underline">Create a brand account</Link></>
          ) : (
            <>Are you a creator? <Link href="/signup?as=creator" className="underline">Join to find paid work</Link></>
          )}
        </p>
      </div>
    </main>
  );
}
