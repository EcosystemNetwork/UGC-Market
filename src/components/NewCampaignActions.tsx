"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

export function NewCampaignButton({
  templateId,
  mode,
  videoTemplate,
  label,
  className = "btn btn-primary",
}: {
  templateId?: string;
  /** "studio" opens the Studio flow instead of the full wizard. */
  mode?: "studio";
  videoTemplate?: string;
  label: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const r = await api<{ next: string }>("/api/campaigns", "POST", templateId ? { templateId } : mode ? { mode, videoTemplate } : {});
            router.push(r.next);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? "Creating…" : label}
      </button>
      {error && <span role="alert" className="text-xs text-bad">{error}</span>}
    </span>
  );
}

export function DeleteTemplateButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button
      className="btn btn-sm btn-ghost text-bad"
      onClick={async () => {
        if (!confirm("Delete this template?")) return;
        await api(`/api/templates/${id}`, "DELETE");
        router.refresh();
      }}
    >
      Delete
    </button>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}
