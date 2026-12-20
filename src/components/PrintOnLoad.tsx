"use client";
import { useEffect } from "react";

export function PrintOnLoad() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="no-print mb-8 flex items-center justify-between rounded-md border border-line bg-paper px-4 py-3 text-sm">
      <span>Use your browser&apos;s print dialog and choose <strong>Save as PDF</strong>.</span>
      <button className="btn btn-sm btn-primary" onClick={() => window.print()}>Print / Save PDF</button>
    </div>
  );
}
