"use client";
import { useState } from "react";
import { TEMPLATE_CATEGORIES, VIDEO_TEMPLATES, templateArt, type VideoTemplate } from "@/lib/video/templates";

/**
 * Browseable grid of UGC video templates, filterable by category. Each card's image
 * shows the format itself (see prisma/render-template-art.ts), so nothing is laid over it.
 */
export function TemplateGallery({
  selected,
  onSelect,
  compact = false,
  templates = VIDEO_TEMPLATES,
}: {
  selected?: string;
  onSelect: (t: VideoTemplate) => void;
  /** Smaller cards for the Studio's side-by-side layout. */
  compact?: boolean;
  /** Templates to offer. Default: all of them. */
  templates?: VideoTemplate[];
}) {
  const [cat, setCat] = useState<string>("All");
  const list = cat === "All" ? templates : templates.filter((t) => t.category === cat);
  return (
    <div>
      <div role="tablist" aria-label="Template categories" className="flex flex-wrap gap-1.5">
        {["All", ...TEMPLATE_CATEGORIES].map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} data-on={cat === c} className="chip py-1 text-xs" onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <ul className={`mt-4 grid gap-3 ${compact ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"}`}>
        {list.map((t) => {
          const on = selected === t.key;
          return (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => onSelect(t)}
                aria-pressed={on}
                className={`group flex h-full w-full flex-col justify-start overflow-hidden rounded-xl border bg-surface text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${on ? "border-accent ring-2 ring-accent" : "border-line hover:border-ink/40"}`}
              >
                <div className="relative aspect-[4/5] w-full shrink-0 overflow-hidden bg-night-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized static file */}
                  <img
                    src={templateArt(t.key)}
                    alt=""
                    width={720}
                    height={900}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
                  />
                  {on && <span className="absolute right-2 top-2 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-white">Selected</span>}
                </div>
                <div className="p-3">
                  <p className="font-semibold leading-tight">{t.name}</p>
                  <p className={`mt-1 line-clamp-2 text-muted ${compact ? "text-[11px] leading-snug" : "text-xs"}`}>{t.tagline}</p>
                  <p className="mt-2 text-[11px] text-muted">{t.beats.length} shots · {t.length}</p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
