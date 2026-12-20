"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../api";

export function PayoutsButton({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button
        className="btn btn-primary"
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const r = await api<{ url?: string }>("/api/creator/payouts", "POST", {});
            if (r.url) window.location.href = r.url;
            else router.refresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening…" : "Set up payouts"}
      </button>
      {error && <p role="alert" className="mt-1 text-sm text-bad">{error}</p>}
    </div>
  );
}
