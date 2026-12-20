import { requireCtx } from "@/lib/auth";
import { CREDIT_PACK, getUsage, PLANS, VIDEO_CREDIT_PACKS, type PlanId } from "@/lib/plans";
import { BillingButton } from "@/components/BillingActions";

export const metadata = { title: "Billing" };

function Meter({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted">{used} / {limit}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-line" role="meter" aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} aria-label={label}>
        <div className={`h-full rounded-full ${pct >= 100 ? "bg-bad" : "bg-ink"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default async function Billing() {
  const ctx = await requireCtx();
  const u = await getUsage(ctx.org.id);
  const devMode = process.env.NODE_ENV !== "production";
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Billing</h1>
      <p className="mt-1 text-muted">Usage resets on the 1st of each month. Failed generations don&apos;t count.</p>

      {devMode && (
        <p className="mt-6 rounded-md border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
          Payments aren&apos;t connected yet (Stripe). In development these buttons switch plans and add credits without charging, so limits can be tested.
        </p>
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_18rem]">
        <section className="card space-y-5 p-6">
          <h2 className="font-semibold">This month on {u.limits.name}</h2>
          <Meter label="Campaign generations" used={u.generations} limit={u.limits.generationsPerMonth} />
          <Meter label="AI section actions" used={u.actions} limit={u.limits.aiActionsPerMonth} />
          {u.limits.videosPerMonth > 0 && <Meter label="Finished videos included" used={u.videos} limit={u.limits.videosPerMonth} />}
        </section>
        <section className="card p-6">
          <h2 className="font-semibold">Campaign credits</h2>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{u.credits}</p>
          <p className="mt-1 text-sm text-muted">Used after your monthly generations run out. ${CREDIT_PACK.price} each, no subscription needed.</p>
          <div className="mt-4"><BillingButton addCredits label={`Buy 1 credit · $${CREDIT_PACK.price}`} /></div>
        </section>
      </div>

      <section className="card mt-6 grid gap-6 p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <h2 className="font-semibold">Video credits</h2>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{u.videoCredits}</p>
          <p className="mt-1 max-w-xl text-sm text-muted">
            One credit renders one finished video (up to 6 shots, voiced, with your real product in frame). Credits are used after
            your plan&apos;s included videos and never expire. Previews are always free, and a failed render gives the credit back.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {VIDEO_CREDIT_PACKS.map((p) => (
            <BillingButton
              key={p.key}
              videoPack={p.key}
              primary={p.credits > 1}
              label={p.credits === 1 ? `1 video · $${p.price}` : `${p.credits} videos · $${p.price} ($${(p.price / p.credits).toFixed(2)} each)`}
            />
          ))}
        </div>
      </section>

      <h2 className="mt-10 font-semibold">Plans</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-4">
        {(Object.keys(PLANS) as PlanId[]).map((id) => {
          const p = PLANS[id];
          const current = u.plan === id;
          return (
            <div key={id} className={`card flex flex-col p-5 ${current ? "border-ink ring-1 ring-ink" : ""}`}>
              <h3 className="font-semibold">{p.name}</h3>
              <p className="mt-2 text-2xl font-semibold">${p.price}<span className="text-sm font-normal text-muted">/mo</span></p>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm text-muted">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
              <div className="mt-5">{current ? <span className="text-sm font-medium">Current plan</span> : <BillingButton plan={id} label={`Switch to ${p.name}`} primary={id === "growth"} />}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
