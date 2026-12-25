"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

export function BillingButton({ plan, pack, label, primary, confirmText, disabled }: { plan?: string; pack?: string; label: string; primary?: boolean; confirmText?: string; disabled?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        className={`btn ${primary ? "btn-primary" : ""}`}
        disabled={busy || disabled}
        onClick={async () => {
          if (confirmText && !confirm(confirmText)) return;
          setBusy(true);
          setMsg(null);
          try {
            const r = await api<{ checkoutUrl?: string; message?: string }>("/api/billing", "POST", { plan, pack });
            if (r.checkoutUrl) {
              window.location.href = r.checkoutUrl;
              return;
            }
            if (r.message) setMsg({ text: r.message, bad: false });
            router.refresh();
          } catch (e) {
            setMsg({ text: (e as Error).message, bad: true });
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </button>
      {msg && <span role={msg.bad ? "alert" : "status"} className={`text-xs ${msg.bad ? "text-bad" : "text-muted"}`}>{msg.text}</span>}
    </span>
  );
}
