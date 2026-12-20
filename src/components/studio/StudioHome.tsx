"use client";
import { useState } from "react";
import Link from "next/link";
import { TemplateGallery } from "./TemplateGallery";
import { NewCampaignButton } from "../NewCampaignActions";
import { templateArt, type VideoTemplate } from "@/lib/video/templates";

export function StudioHome({ campaigns }: { campaigns: { id: string; name: string; updatedAt: string }[] }) {
  const [picked, setPicked] = useState<VideoTemplate | null>(null);
  return (
    <div className="mx-auto max-w-6xl px-6 py-10 pb-40">
      <p className="eyebrow">Studio</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">UGC video templates</h1>
      <p className="mt-1 max-w-2xl text-muted">
        Pick a proven format, choose an influencer, add your product, and prompt. Each template is a shot-by-shot structure the AI follows; your prompt
        supplies the angle and the offer.
      </p>

      <div className="mt-8">
        <TemplateGallery selected={picked?.key} onSelect={setPicked} />
      </div>

      {picked && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] backdrop-blur md:left-60">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized static file */}
            <img src={templateArt(picked.key)} alt="" className="h-15 w-12 shrink-0 rounded-lg object-cover" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{picked.name}</p>
              <p className="truncate text-sm text-muted">{picked.tagline}</p>
            </div>
            <NewCampaignButton mode="studio" videoTemplate={picked.key} label="Use in a new campaign" className="btn btn-accent" />
            {campaigns.length > 0 && (
              <details className="relative">
                <summary className="btn cursor-pointer list-none">Use in a campaign ▾</summary>
                <ul className="absolute bottom-full right-0 mb-2 max-h-72 w-72 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
                  {campaigns.map((c) => (
                    <li key={c.id}>
                      <Link href={`/campaigns/${c.id}/studio?template=${picked.key}`} className="block truncate px-4 py-2 text-sm hover:bg-paper">
                        {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setPicked(null)} aria-label="Close">✕</button>
          </div>
        </div>
      )}
    </div>
  );
}
