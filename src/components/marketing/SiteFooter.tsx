import Link from "next/link";

const COLS = [
  ["Product", [["Creator directory", "/creators"], ["Open briefs", "/briefs"], ["For AI agents", "/for-agents"], ["Creator roster", "/#creators"], ["How it works", "/#how"], ["What you get", "/#deliverables"], ["Pricing", "/#pricing"]]],
  ["Company", [["Trust & compliance", "/#trust"], ["FAQ", "/#faq"]]],
  ["Account", [["Sign in", "/signin"], ["Create account", "/signup"], ["Join as a creator", "/signup?as=creator"]]],
] as const;

export function SiteFooter() {
  return (
    <footer className="bg-night text-white/60">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <p className="text-lg font-semibold text-white">UGC Market</p>
          <p className="mt-3 max-w-xs text-sm leading-relaxed">
            Done-for-you UGC video ads from a curated roster of 100 openly-AI creators. Licensed, labelled and ready to run.
          </p>
        </div>
        {COLS.map(([title, links]) => (
          <div key={title}>
            <p className="eyebrow-dark">{title}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {links.map(([label, href]) => (
                <li key={href}><Link href={href} className="transition-colors hover:text-white">{label}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs">
          <span>© {new Date().getFullYear()} UGC Market. All rights reserved.</span>
          <span>Every creator on UGC Market is an AI character, and every video says so.</span>
        </div>
      </div>
    </footer>
  );
}
