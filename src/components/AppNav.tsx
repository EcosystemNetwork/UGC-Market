"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// 24px stroke icons (outline style). Paths only, so no icon dependency.
const ICONS: Record<string, string> = {
  overview: "M4 5h7v7H4zM13 5h7v4h-7zM13 11h7v8h-7zM4 14h7v5H4z",
  updates: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  campaigns: "M4 7h16M4 12h16M4 17h10",
  plus: "M12 5v14M5 12h14",
  studio: "M4 6h12v12H4zM16 10l4-2v8l-4-2",
  generations: "M5 4h14v16H5zM9 9l5 3-5 3z",
  models: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0",
  directory: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 19a6 6 0 0 0-3-5",
  templates: "M5 4h10l4 4v12H5zM14 4v5h5",
  billing: "M3 7h18v10H3zM3 11h18",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
};

export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

const GROUPS: { title?: string; items: { href: string; label: string; icon: string }[] }[] = [
  {
    items: [
      { href: "/dashboard", label: "Overview", icon: "overview" },
      { href: "/campaigns", label: "Campaigns", icon: "campaigns" },
      { href: "/updates", label: "Updates", icon: "updates" },
    ],
  },
  {
    title: "Create",
    items: [
      { href: "/studio", label: "Studio", icon: "studio" },
      { href: "/generations", label: "My generations", icon: "generations" },
      { href: "/templates", label: "Templates", icon: "templates" },
    ],
  },
  {
    title: "Talent",
    items: [
      { href: "/models", label: "AI roster", icon: "models" },
      { href: "/creators", label: "Creator directory", icon: "directory" },
    ],
  },
  {
    title: "Account",
    items: [
      { href: "/billing", label: "Billing", icon: "billing" },
      { href: "/settings", label: "Brand settings", icon: "settings" },
    ],
  },
];

function isActive(path: string, href: string) {
  if (href === "/campaigns") return path === "/campaigns" || (path.startsWith("/campaigns/") && path !== "/campaigns/new");
  return path === href || path.startsWith(`${href}/`);
}

export function AppNav({ unread = 0 }: { unread?: number }) {
  const path = usePathname();
  const newActive = path === "/campaigns/new";
  return (
    <nav aria-label="App" className="relative flex gap-1 overflow-x-auto md:flex-col md:gap-5 md:overflow-visible">
      <Link
        href="/campaigns/new"
        aria-current={newActive ? "page" : undefined}
        className="flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgba(232,82,42,0.9)] transition hover:brightness-105"
      >
        <Icon name="plus" className="h-4 w-4" /> New campaign
      </Link>
      {GROUPS.map((g, gi) => (
        <div key={gi} className="flex gap-1 md:flex-col md:gap-0.5">
          {g.title && <p className="hidden px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35 md:block">{g.title}</p>}
          {g.items.map((n) => {
            const active = isActive(path, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? "bg-white/10 font-medium text-white" : "text-white/60 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon name={n.icon} />
                {n.label}
                {n.href === "/updates" && unread > 0 && (
                  <span className="rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">
                    {unread > 99 ? "99+" : unread}<span className="sr-only"> unread</span>
                  </span>
                )}
                {active && <span aria-hidden className="ml-auto hidden h-1.5 w-1.5 rounded-full bg-accent md:block" />}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
