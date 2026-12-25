"use client";
import { useId } from "react";
import { KIND_COPY, PRODUCT_KINDS, type ProductKind } from "@/lib/campaign-schema";

const HINTS: Record<ProductKind, string> = {
  product: "Something people hold. You'll add photos of it.",
  app: "No photo needed. Add its store or download link.",
  website: "No photo needed. Add its address.",
};

/** What the campaign promotes. Apps and websites use a link in place of product photos. */
export function PromoteField({ value, onChange, disabled }: { value: ProductKind; onChange: (k: ProductKind) => void; disabled?: boolean }) {
  const name = useId();
  return (
    <fieldset disabled={disabled}>
      <legend className="label">What are you promoting?</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {PRODUCT_KINDS.map((k) => (
          <label
            key={k}
            className={`cursor-pointer rounded-xl border bg-surface p-4 transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${value === k ? "border-accent ring-1 ring-accent" : "border-line hover:border-ink/40"} ${disabled ? "pointer-events-none opacity-60" : ""}`}
          >
            <input type="radio" className="sr-only" name={name} value={k} checked={value === k} onChange={() => onChange(k)} />
            <span className="block font-medium">{KIND_COPY[k].option}</span>
            <span className="mt-1 block text-xs text-muted">{HINTS[k]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
