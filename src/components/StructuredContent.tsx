"use client";
import type { ReactNode } from "react";
import { humanize } from "@/lib/render";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

const TITLE_KEYS = ["title", "concept", "platform", "profile", "milestone", "phase", "deliverable", "criterion", "question", "scene", "issue"];

function titleOf(o: Record<string, Json>): string | null {
  for (const k of TITLE_KEYS) if (typeof o[k] === "string" && o[k]) return o[k] as string;
  if (typeof o.shot === "string" && typeof o.type === "string") return `Shot ${o.shot} · ${o.type}`;
  return null;
}

/* ------------------------------ read view ------------------------------ */

/** Adds a control to each item of one top-level list, e.g. Select on every script. */
export type ItemAction = { field: string; render: (index: number) => ReactNode };

export function ContentView({ value, itemAction }: { value: unknown; itemAction?: ItemAction }) {
  return <ViewNode value={value as Json} depth={0} itemAction={itemAction} />;
}

function ViewNode({ value, depth, itemAction, renderItem }: { value: Json; depth: number; itemAction?: ItemAction; renderItem?: ItemAction["render"] }) {
  if (value === null || value === "") return <span className="text-muted">-</span>;
  if (typeof value === "string") return <p className="whitespace-pre-wrap leading-relaxed">{value}</p>;
  if (typeof value === "number" || typeof value === "boolean") return <span>{String(value)}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted">None</span>;
    if (value.every((v) => typeof v !== "object" || v === null))
      return (
        <ul className="list-disc space-y-1.5 pl-5 marker:text-muted">
          {value.map((v, i) => <li key={i} className="leading-relaxed">{String(v)}</li>)}
        </ul>
      );
    return (
      <div className={`grid gap-3 ${depth === 0 && value.length > 1 ? "" : ""}`}>
        {value.map((v, i) => {
          const o = v as Record<string, Json>;
          const t = titleOf(o);
          if ("score" in o && "criterion" in o) return <ScoreRow key={i} o={o} />;
          return (
            <div key={i} className="rounded-md border border-line bg-paper/60 p-4">
              {(t || renderItem) && (
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  {t && <h4 className="font-semibold">{t}</h4>}
                  {renderItem?.(i)}
                </div>
              )}
              <dl className="grid gap-3">
                {Object.entries(o)
                  .filter(([, x]) => x !== t)
                  .map(([k, x]) => (
                    <div key={k} className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-4">
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted sm:pt-0.5">{humanize(k)}</dt>
                      <dd className="text-sm"><ViewNode value={x} depth={depth + 1} /></dd>
                    </div>
                  ))}
              </dl>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <dl className="space-y-6">
      {Object.entries(value).map(([k, x]) => (
        <div key={k}>
          <dt className="mb-2 text-sm font-semibold">{humanize(k)}</dt>
          <dd className="text-[15px]"><ViewNode value={x} depth={depth + 1} renderItem={k === itemAction?.field ? itemAction.render : undefined} /></dd>
        </div>
      ))}
    </dl>
  );
}

function ScoreRow({ o }: { o: Record<string, Json> }) {
  const score = Number(o.score);
  const tone = score >= 8 ? "bg-ok" : score >= 6 ? "bg-warn" : "bg-bad";
  return (
    <div className="grid grid-cols-[9rem_3rem_1fr] items-start gap-4 border-b border-line pb-3 text-sm last:border-0">
      <span className="font-medium">{String(o.criterion)}</span>
      <span className="flex items-center gap-1.5 font-mono">
        <span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden />
        {score}/10
      </span>
      <span className="text-muted">{String(o.explanation)}</span>
    </div>
  );
}

/* ------------------------------ edit view ------------------------------ */

function blankLike(v: Json): Json {
  if (typeof v === "string") return "";
  if (typeof v === "number") return 0;
  if (typeof v === "boolean") return false;
  if (Array.isArray(v)) return [];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  return "";
}

export function ContentEditor({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  return <EditNode value={value as Json} onChange={onChange as (v: Json) => void} label="" />;
}

function EditNode({ value, onChange, label }: { value: Json; onChange: (v: Json) => void; label: string }) {
  if (typeof value === "string")
    return (
      <textarea
        aria-label={label || "Text"}
        className="input min-h-[2.5rem] resize-y"
        rows={Math.min(10, Math.max(1, Math.ceil(value.length / 80) + (value.match(/\n/g)?.length ?? 0)))}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  if (typeof value === "number")
    return <input aria-label={label} type="number" className="input w-28" value={value} onChange={(e) => onChange(Number(e.target.value))} />;
  if (typeof value === "boolean") return <input aria-label={label} type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />;
  if (value === null) return null;

  if (Array.isArray(value)) {
    const template = value[0] !== undefined ? blankLike(value[0]) : "";
    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <div key={i} className={typeof item === "object" && item !== null ? "rounded-md border border-line p-3" : "flex items-start gap-2"}>
            <div className="min-w-0 flex-1">
              <EditNode value={item} label={`${label} ${i + 1}`} onChange={(v) => onChange(value.map((x, j) => (j === i ? v : x)))} />
            </div>
            <div className={typeof item === "object" && item !== null ? "mt-2 flex justify-end gap-2" : "flex gap-1 pt-1"}>
              {i > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Move ${label} ${i + 1} up`} onClick={() => onChange(value.map((x, j) => (j === i - 1 ? value[i] : j === i ? value[i - 1] : x)))}>↑</button>
              )}
              <button type="button" className="btn btn-ghost btn-sm text-bad" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </div>
        ))}
        <button type="button" className="btn btn-sm" onClick={() => onChange([...value, template])}>+ Add {label ? humanize(label).toLowerCase().replace(/s$/, "") : "item"}</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Object.entries(value).map(([k, x]) => (
        <div key={k}>
          <div className="label">{humanize(k)}</div>
          <EditNode value={x} label={k} onChange={(v) => onChange({ ...value, [k]: v })} />
        </div>
      ))}
    </div>
  );
}
