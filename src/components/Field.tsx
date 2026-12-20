"use client";
import { useId } from "react";

type Common = { label: string; hint?: string; required?: boolean; value: string; onChange: (v: string) => void; placeholder?: string };

export function TextField({ label, hint, required, value, onChange, placeholder, type = "text" }: Common & { type?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label} {required && <span className="text-accent" aria-hidden>*</span>}
      </label>
      <input id={id} className="input" type={type} value={value} placeholder={placeholder} required={required} aria-describedby={hint ? `${id}-h` : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <p id={`${id}-h`} className="hint">{hint}</p>}
    </div>
  );
}

export function AreaField({ label, hint, required, value, onChange, placeholder, rows = 3 }: Common & { rows?: number }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label} {required && <span className="text-accent" aria-hidden>*</span>}
      </label>
      <textarea id={id} className="input" rows={rows} value={value} placeholder={placeholder} required={required} aria-describedby={hint ? `${id}-h` : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <p id={`${id}-h`} className="hint">{hint}</p>}
    </div>
  );
}

export function ChipGroup({ label, options, value, onChange, hint, required, single }: { label: string; options: readonly string[]; value: string[]; onChange: (v: string[]) => void; hint?: string; required?: boolean; single?: boolean }) {
  const id = useId();
  return (
    <fieldset aria-describedby={hint ? `${id}-h` : undefined}>
      <legend className="label">
        {label} {required && <span className="text-accent" aria-hidden>*</span>}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button
              key={o}
              type="button"
              className="chip"
              data-on={on}
              aria-pressed={on}
              onClick={() => onChange(single ? [o] : on ? value.filter((x) => x !== o) : [...value, o])}
            >
              {o}
            </button>
          );
        })}
      </div>
      {hint && <p id={`${id}-h`} className="hint">{hint}</p>}
    </fieldset>
  );
}
