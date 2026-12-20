import Link from "next/link";
import { requireCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { getUsage } from "@/lib/plans";
import { AppNav } from "@/components/AppNav";
import { BrandMark } from "@/components/marketing/SiteHeader";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const usage = await getUsage(ctx.org.id).catch(() => null);
  const unread = await db.notification.count({ where: { userId: ctx.user.id, readAt: null } }).catch(() => 0);
  const initials = (ctx.user.name || ctx.user.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const videoPct = usage ? Math.min(100, Math.round((usage.videos / Math.max(1, usage.limits.videosPerMonth)) * 100)) : 0;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="no-print bg-night text-white md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0">
        <div className="flex h-full flex-col gap-6 p-4 md:overflow-y-auto">
          <div className="flex items-center justify-between">
            <Link href="/dashboard" className="inline-flex items-center gap-2.5 px-1 font-semibold tracking-tight">
              <BrandMark />
              UGC Market
            </Link>
            {/* The sidebar footer, with its own sign-out button, is hidden on phones. */}
            <form action="/api/auth/signout" method="post" className="md:hidden">
              <button className="rounded-md px-3 py-2 text-sm text-white/75 transition hover:bg-white/10 hover:text-white">Sign out</button>
            </form>
          </div>
          <AppNav unread={unread} />

          <div className="mt-auto hidden space-y-3 md:block">
            {usage && (
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">{usage.limits.name} plan</span>
                  <Link href="/billing" className="text-accent hover:underline">{usage.plan === "agency" ? "Manage" : "Upgrade"}</Link>
                </div>
                <div className="mt-3 flex justify-between text-xs text-white/55">
                  <span>Finished videos</span>
                  <span>
                    {usage.videosLeft} left{usage.videoCredits ? ` · ${usage.videoCredits} credit${usage.videoCredits === 1 ? "" : "s"}` : ""}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Included videos used this month" aria-valuenow={videoPct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${videoPct}%` }} />
                </div>
                <p className="mt-2 text-xs text-white/55">{usage.generationsLeft} campaign generation{usage.generationsLeft === 1 ? "" : "s"} left</p>
              </div>
            )}
            <div className="flex items-center gap-3 rounded-xl px-1.5 py-1">
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-rose-500 text-xs font-bold">{initials}</span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{ctx.org.name}</p>
                <p className="truncate text-xs text-white/50">{ctx.user.email}</p>
              </div>
              <form action="/api/auth/signout" method="post">
                <button title="Sign out" aria-label="Sign out" className="rounded-md p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                    <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />
                  </svg>
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
