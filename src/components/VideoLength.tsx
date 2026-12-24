"use client";
import Link from "next/link";
import { CENTS_PER_SECOND, dollars, formatSeconds, MAX_PREVIEW_SECONDS, VIDEO_LENGTHS } from "@/lib/pricing";

/** Pick the finished length and see what it uses before rendering. */
export function VideoLength({ seconds, onChange, secondsLeft, finals, disabled }: { seconds: number; onChange: (s: number) => void; secondsLeft: number; finals: boolean; disabled?: boolean }) {
  const short = finals && secondsLeft < seconds;
  return (
    <div className="text-sm">
      <label className="block">
        <span className="font-medium">Length</span>
        <select className="input mt-1.5" value={seconds} onChange={(e) => onChange(Number(e.target.value))} disabled={disabled}>
          {VIDEO_LENGTHS.map((s) => <option key={s} value={s}>Up to {formatSeconds(s)} · {dollars(s * CENTS_PER_SECOND)}</option>)}
        </select>
      </label>
      <p className={`mt-1 text-xs ${short ? "text-bad" : "text-muted"}`}>
        {finals ? (
          <>
            You have {formatSeconds(secondsLeft)} left. {short ? <Link href="/billing" className="underline">Add seconds</Link> : "You only use the seconds delivered."}
          </>
        ) : (
          "Finished videos aren't set up on this server yet. Previews are free."
        )}
        {seconds > MAX_PREVIEW_SECONDS && ` Previews show up to ${formatSeconds(MAX_PREVIEW_SECONDS)}. Long videos can take an hour or more to render.`}
      </p>
    </div>
  );
}
