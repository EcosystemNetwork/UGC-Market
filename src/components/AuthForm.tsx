"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { TextField } from "./Field";

export function AuthForm({ mode, as }: { mode: "signin" | "signup"; as?: "creator" }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", business: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ next: string }>(`/api/auth/${mode}`, "POST", { ...f, as });
      router.push(r.next);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {mode === "signup" && (
        <>
          <TextField label="Your name" required value={f.name} onChange={set("name")} />
          {as !== "creator" && <TextField label="Business name" required value={f.business} onChange={set("business")} />}
        </>
      )}
      <TextField label="Email" type="email" required value={f.email} onChange={set("email")} />
      <TextField label="Password" type="password" required value={f.password} onChange={set("password")} hint={mode === "signup" ? "At least 8 characters." : undefined} />
      {error && <p role="alert" className="rounded-md bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      <button className="btn btn-primary w-full rounded-full py-3 text-base" disabled={busy}>
        {busy ? "Working…" : mode === "signup" ? "Create account" : "Sign in"}
      </button>
      <p className="text-center text-sm text-muted">
        {mode === "signup" ? (
          <>Already have an account? <Link className="text-ink underline" href="/signin">Sign in</Link></>
        ) : (
          <>New here? <Link className="text-ink underline" href={as === "creator" ? "/signup?as=creator" : "/signup"}>Create an account</Link></>
        )}
      </p>
    </form>
  );
}
