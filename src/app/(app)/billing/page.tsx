import { requireCtx } from "@/lib/auth";
import { CENTS_PER_SECOND, dollars, formatSeconds, getUsage, PLAN_IDS, PLANS, SECOND_PACKS } from "@/lib/plans";
import { feeBps } from "@/lib/marketplace/fees";
import { paymentsMode } from "@/lib/marketplace/stripe";
import { BillingButton } from "@/components/BillingActions";

export const metadata = { title: "Billing" };

function Meter({ used, limit, label, format = String }: { used: number; limit: number; label: string; format?: (n: number) => string }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted">{format(used)} / {format(limit)}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-line" role="meter" aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} aria-label={label}>
        <div className={`h-full rounded-full ${pct >= 100 ? "bg-bad" : "bg-ink"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default async function Billing({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const ctx = await requireCtx();
  const u = await getUsage(ctx.org.id);
  const mode = paymentsMode();
  const { paid } = await searchParams;
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
      <p className="mt-1 text-muted">Finished video is priced by the second. Previews and failed renders are free.</p>

      {paid && <p role="status" className="mt-6 rounded-md border border-ok/30 bg-ok/10 px-4 py-3 text-sm">Thanks, your payment went through. It can take a minute to show here; refresh if it hasn&apos;t.</p>}
      {mode !== "stripe" && (
        <p className="mt-6 rounded-md border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
          {mode === "off" ? "Payments aren't switched on yet, so plans and seconds can't be bought." : "Test mode: these buttons change your plan and add seconds without charging."}
        </p>
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_20rem]">
        <section className="card space-y-5 p-6">
          <h2 className="font-semibold">This month on {u.limits.name}</h2>
          {u.limits.secondsPerMonth > 0 && <Meter label="Finished video included" used={u.planSeconds} limit={u.limits.secondsPerMonth} format={formatSeconds} />}
          <Meter label="Campaigns written" used={u.generations} limit={u.limits.generationsPerMonth} />
          <Meter label="AI edits" used={u.actions} limit={u.limits.aiActionsPerMonth} />
          {u.canceling && <p className="text-sm text-muted">{u.limits.name} ends when the month you&apos;ve paid for does. Seconds you bought stay.</p>}
        </section>
        <section className="card p-6">
          <h2 className="font-semibold">Finished video left</h2>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{formatSeconds(u.secondsLeft)}</p>
          <p className="mt-1 text-sm text-muted">{formatSeconds(u.planSecondsLeft)} from your plan and {formatSeconds(u.purchasedSeconds)} bought.</p>
        </section>
      </div>

      <section className="card mt-6 p-6">
        <h2 className="font-semibold">Add seconds</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          No subscription needed. They never expire and are used after your plan&apos;s included seconds. You&apos;re only charged for the seconds
          delivered, and the end card is free.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          {SECOND_PACKS.map((p) => (
            <BillingButton key={p.key} pack={p.key} primary={p.key === "min5"} disabled={mode === "off"} label={`${formatSeconds(p.seconds)} · $${p.price} ($${(p.price / p.seconds).toFixed(2)}/sec)`} />
          ))}
        </div>
      </section>

      <h2 className="mt-10 font-semibold">Plans</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-4">
        {PLAN_IDS.map((id) => {
          const p = PLANS[id];
          const current = u.plan === id;
          const up = p.price > u.limits.price;
          const confirmText =
            mode !== "stripe" || u.plan === "free" ? undefined
            : up ? `Upgrade to ${p.name}? Your card is charged $${p.price} now and a new month starts today. Unused seconds from ${u.limits.name} are kept.`
            : `Leave ${u.limits.name}? It stays active until the end of the month you've paid for.`;
          return (
            <div key={id} className={`card flex flex-col p-5 ${current ? "border-ink ring-1 ring-ink" : ""}`}>
              <h3 className="font-semibold">{p.name}</h3>
              <p className="mt-2 text-2xl font-semibold">${p.price}<span className="text-sm font-normal text-muted">/mo</span></p>
              <p className="mt-1 text-sm font-medium">{p.secondsPerMonth ? `${formatSeconds(p.secondsPerMonth)} of finished video` : "Pay as you go"}</p>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm text-muted">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
              <div className="mt-5">
                {current && !u.canceling ? (
                  <span className="text-sm font-medium">Current plan</span>
                ) : (
                  <BillingButton plan={id} disabled={mode === "off"} label={current ? `Keep ${p.name}` : `Switch to ${p.name}`} primary={id === "growth"} confirmText={current ? undefined : confirmText} />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-sm text-muted">
        Video beyond your plan costs up to {dollars(CENTS_PER_SECOND)} a second. Hiring a human creator is separate: you pay the price you set in the brief
        plus a {feeBps() / 100}% service fee.
      </p>
    </div>
  );
}
