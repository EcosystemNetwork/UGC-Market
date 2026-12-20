import { notFound } from "next/navigation";
import { getAdminCtx } from "@/lib/auth";
import { db } from "@/lib/db";
import { MarketShell } from "@/components/market/MarketShell";
import { DisputeActions } from "@/components/market/DisputeActions";
import { usd } from "@/lib/marketplace/fees";

export const metadata = { title: "Disputes" };

/** Platform admins settle disputed hires: pay the creator or refund the brand. */
export default async function Disputes() {
  if (!(await getAdminCtx())) notFound();
  const include = {
    brief: { include: { organization: { select: { name: true } } } },
    creator: { select: { displayName: true, handle: true } },
    model: { select: { name: true } },
    submissions: { orderBy: { createdAt: "asc" as const } },
    ledger: { orderBy: { createdAt: "asc" as const } },
  };
  const [open, resolved] = await Promise.all([
    db.application.findMany({ where: { hireStatus: "disputed" }, orderBy: { updatedAt: "asc" }, include }),
    db.application.findMany({ where: { disputeResolvedAt: { not: null } }, orderBy: { disputeResolvedAt: "desc" }, take: 20, include }),
  ]);
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "-");

  return (
    <MarketShell>
      <div className="mx-auto max-w-5xl px-5 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Disputes</h1>
        <p className="mt-1 text-sm text-muted">Money stays in escrow until you decide. Both sides are emailed your note.</p>

        <h2 className="mt-8 text-lg font-semibold">Open <span className="font-normal text-muted">({open.length})</span></h2>
        {open.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No open disputes.</p>
        ) : (
          <ul className="mt-3 space-y-4">
            {open.map((a) => (
              <li key={a.id} className="card p-5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{a.brief.title}</p>
                  <p>{usd(a.amountCents)} to creator · {usd(a.feeCents)} fee{a.chargeRef ? "" : " · simulated payment"}</p>
                </div>
                <p className="text-muted">
                  Brand: {a.brief.organization.name} · {a.kind === "ai" ? `AI model: ${a.model?.name}` : `Creator: ${a.creator?.displayName} (@${a.creator?.handle})`} · {a.revisions} revision(s)
                </p>
                <p className="mt-3 rounded-md bg-bad/10 px-3 py-2">Reason: {a.disputeReason}</p>
                {a.submissions.length > 0 && (
                  <ol className="mt-3 space-y-1">
                    {a.submissions.map((s, i) => (
                      <li key={s.id}>
                        v{i + 1} ({day(s.createdAt)}): <a href={s.videoUrl} target="_blank" rel="noreferrer noopener" className="underline">open video</a>
                        {s.decision && <span className="text-muted"> · {s.decision}{s.feedback ? `: ${s.feedback}` : ""}</span>}
                        {s.videoUrl.startsWith("/api/") && <video src={s.videoUrl} controls preload="none" className="my-2 aspect-[9/16] w-40 rounded-md bg-black" />}
                      </li>
                    ))}
                  </ol>
                )}
                <p className="mt-2 text-xs text-muted">Ledger: {a.ledger.map((l) => `${l.kind} ${usd(l.amountCents)}`).join(" · ") || "none"}</p>
                <DisputeActions applicationId={a.id} creatorAmount={usd(a.amountCents)} refundAmount={usd(a.amountCents + a.feeCents)} />
              </li>
            ))}
          </ul>
        )}

        {resolved.length > 0 && (
          <>
            <h2 className="mt-10 text-lg font-semibold">Recently resolved</h2>
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-surface text-sm">
              {resolved.map((a) => (
                <li key={a.id} className="px-4 py-3">
                  <span className="font-medium">{a.brief.title}</span> · {a.disputeResolution === "released" ? "paid creator" : "refunded brand"} · {day(a.disputeResolvedAt)}
                  <p className="text-muted">{a.disputeNote}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </MarketShell>
  );
}
