import Link from "next/link";
import type { DirectoryCard } from "@/lib/marketplace/creators";

const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function CreatorCard({ c }: { c: DirectoryCard }) {
  const price = c.rateCents ? `${usd(c.rateCents)}/video` : c.kind === "ai" ? "Brief price" : "On request";
  return (
    <li className="flex flex-col">
      <Link href={`/creators/${c.handle}`} className="group flex flex-1 flex-col focus-visible:outline-none">
        <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-night ring-accent group-focus-visible:ring-2">
          {c.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote creator/LOAR images
            <img src={c.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105" />
          ) : (
            <div className="grid h-full place-items-center text-5xl font-semibold text-white/30">{c.name.slice(0, 1)}</div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/5 to-transparent" />
          <span className={`absolute left-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur ${c.kind === "ai" ? "bg-black/55 text-white" : "bg-white/90 text-night"}`}>
            {c.kind === "ai" ? "AI creator" : "Creator"}
          </span>
          {!c.acceptingWork && (
            <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white/80 backdrop-blur">Not taking work</span>
          )}
          <div className="absolute inset-x-0 bottom-0 p-4 text-white">
            <p className="flex items-center gap-1.5 font-semibold leading-tight">
              <span className="truncate">{c.name}</span>
              {c.kind === "human" && c.verified && <span title="Verified" className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-sky-500 text-[9px]">✓</span>}
            </p>
            {c.headline && <p className="mt-0.5 line-clamp-1 text-xs text-white/65">{c.headline}</p>}
            {c.niches.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {c.niches.slice(0, 2).map((n) => (
                  <span key={n} className="max-w-full truncate rounded-full bg-white/15 px-2 py-0.5 text-[11px] backdrop-blur">{n}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-1 pt-3 text-sm">
          <span className="font-semibold">{price}</span>
          <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
            {c.rating && <span><span className="text-amber-500">★</span> {c.rating.average} ({c.rating.count})</span>}
            {c.kind === "human" && c.activeRecently && <span>Active this week</span>}
            {c.kind === "ai" && c.styles.length > 0 && <span>{c.styles.length} look{c.styles.length === 1 ? "" : "s"}</span>}
            {c.location && c.kind === "human" && <span className="max-w-[8rem] truncate">{c.location}</span>}
          </span>
        </div>
      </Link>
    </li>
  );
}
