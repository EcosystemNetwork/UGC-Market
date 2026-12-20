"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { AreaField, ChipGroup, TextField } from "../Field";

const PLATFORM_OPTIONS = ["TikTok", "Instagram Reels", "YouTube Shorts", "YouTube", "Facebook", "Pinterest", "X", "LinkedIn"] as const;

type Values = {
  displayName: string;
  headline: string;
  bio: string;
  location: string;
  country: string;
  remote: boolean;
  niches: string;
  platforms: string[];
  languages: string;
  portfolio: string;
  avatarUrl: string;
  rate: string;
  acceptingWork: boolean;
};

export function CreatorProfileForm({ initial }: { initial: Values }) {
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Values>(k: K) => (v: Values[K]) => setF((p) => ({ ...p, [k]: v }));

  return (
    <form
      className="card mt-3 grid gap-4 p-5 md:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          await api("/api/creator/profile", "PUT", { ...f, portfolio: f.portfolio.split(/\s+/).filter(Boolean) });
          setMsg({ text: "Saved.", bad: false });
          router.refresh();
        } catch (err) {
          setMsg({ text: (err as Error).message, bad: true });
        } finally {
          setBusy(false);
        }
      }}
    >
      <TextField label="Display name" required value={f.displayName} onChange={set("displayName")} />
      <TextField label="Price per video (USD)" required value={f.rate} onChange={set("rate")} hint="Brands see this in the directory. Each brief sets its own price." />
      <TextField label="Headline" value={f.headline} onChange={set("headline")} placeholder="Skincare and wellness UGC, calm and honest" />
      <TextField label="Photo link" value={f.avatarUrl} onChange={set("avatarUrl")} placeholder="https://…" />
      <AreaField label="About you" rows={4} value={f.bio} onChange={set("bio")} />
      <TextField label="Portfolio links (space or line separated)" value={f.portfolio} onChange={set("portfolio")} placeholder="https://www.tiktok.com/@you/video/…" />
      <TextField label="City" value={f.location} onChange={set("location")} />
      <TextField label="Country" value={f.country} onChange={set("country")} />
      <TextField label="Niches (comma-separated)" value={f.niches} onChange={set("niches")} placeholder="skincare, fitness, pets" />
      <TextField label="Languages (comma-separated)" value={f.languages} onChange={set("languages")} />
      <div className="md:col-span-2">
        <ChipGroup label="Platforms" options={PLATFORM_OPTIONS} value={f.platforms} onChange={set("platforms")} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.acceptingWork} onChange={(e) => set("acceptingWork")(e.target.checked)} /> Accepting work
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.remote} onChange={(e) => set("remote")(e.target.checked)} /> I work remotely
      </label>
      <div className="flex items-center gap-3 md:col-span-2">
        <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
        {msg && <p role={msg.bad ? "alert" : "status"} className={`text-sm ${msg.bad ? "text-bad" : "text-ok"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}
