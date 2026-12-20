"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { AreaField } from "../Field";

export function ApplyForm({ briefId, price }: { briefId: string; price: string }) {
  const router = useRouter();
  const [pitch, setPitch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api(`/api/briefs/${briefId}/apply`, "POST", { pitch });
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
      className="space-y-3"
    >
      <AreaField label={`Apply for ${price}`} required rows={4} value={pitch} onChange={setPitch} hint="Why you're a fit: your niche, audience, and a past video like this one." />
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button className="btn btn-primary" disabled={busy || pitch.trim().length < 20}>{busy ? "Sending…" : "Apply"}</button>
    </form>
  );
}
