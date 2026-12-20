"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

export function BillingButton({ plan, addCredits, videoPack, label, primary }: { plan?: string; addCredits?: boolean; videoPack?: string; label: string; primary?: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        className={`btn ${primary ? "btn-primary" : ""}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await api("/api/billing", "POST", { plan, addCredits, videoPack });
            router.refresh();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </button>
      {err && <span role="alert" className="text-xs text-bad">{err}</span>}
    </span>
  );
}
