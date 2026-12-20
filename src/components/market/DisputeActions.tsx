"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";
import { AreaField } from "../Field";

export function DisputeActions({ applicationId, creatorAmount, refundAmount }: { applicationId: string; creatorAmount: string; refundAmount: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve(outcome: "release" | "refund") {
    const label = outcome === "release" ? `pay the creator ${creatorAmount}` : `refund the brand ${refundAmount}`;
    if (!confirm(`Resolve this dispute and ${label}? This moves money and can't be undone.`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/disputes/${applicationId}`, "POST", { outcome, note });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 space-y-2 border-t border-line pt-4">
      <AreaField label="Resolution note (sent to both sides)" rows={2} value={note} onChange={setNote} />
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary btn-sm" disabled={busy || note.trim().length < 10} onClick={() => resolve("release")}>Pay creator {creatorAmount}</button>
        <button className="btn btn-sm" disabled={busy || note.trim().length < 10} onClick={() => resolve("refund")}>Refund brand {refundAmount}</button>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    </div>
  );
}
