import Link from "next/link";

const LINKS = [
  ["Creators", "/creators"],
  ["Open briefs", "/briefs"],
  ["How it works", "/#how"],
  ["Pricing", "/#pricing"],
  ["For agents", "/for-agents"],
  ["FAQ", "/#faq"],
] as const;

export function BrandMark({ inverted = false }: { inverted?: boolean }) {
  return (
    <span aria-hidden className={`relative grid h-8 w-8 place-items-center rounded-lg text-[14px] font-bold ${inverted ? "bg-night text-white" : "bg-white text-night"}`}>
      U
      <span className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-accent" />
    </span>
  );
}

/**
 * Dark, translucent header shared by every public page.
 * `who` says who is signed in, so the right-hand button opens their workspace.
 */
export function SiteHeader({ signedIn, who }: { signedIn?: boolean; who?: "brand" | "creator" | null }) {
  const role = who ?? (signedIn ? "brand" : null);
  return (
    <header className="no-print sticky top-0 z-30 border-b border-white/10 bg-night/80 text-white backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-5">
        <Link href="/" className="inline-flex items-center gap-2.5 font-semibold tracking-tight">
          <BrandMark />
          <span className="whitespace-nowrap text-[15px]">UGC Market</span>
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-7 text-sm text-white/65 lg:flex">
          {LINKS.map(([label, href]) => (
            <Link key={href} href={href} className="transition-colors hover:text-white">{label}</Link>
          ))}
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          {role === "brand" ? (
            <Link href="/dashboard" className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-night transition hover:bg-white/90">Open dashboard</Link>
          ) : role === "creator" ? (
            <Link href="/creator" className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-night transition hover:bg-white/90">My work</Link>
          ) : (
            <>
              <Link href="/signin" className="inline-flex whitespace-nowrap rounded-full px-2 py-2 text-sm text-white/75 transition hover:text-white sm:px-3">Sign in</Link>
              <Link href="/signup?as=creator" className="hidden rounded-full border border-white/20 px-4 py-2 text-sm text-white/90 transition hover:bg-white/10 md:inline-flex">Find work</Link>
              <Link href="/signup" className="whitespace-nowrap rounded-full bg-white px-3 sm:px-4 py-2 text-sm font-semibold text-night transition hover:bg-white/90">Start a campaign</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
