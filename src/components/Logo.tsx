import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 font-semibold tracking-tight text-ink">
      <span aria-hidden className="relative grid h-7 w-7 place-items-center rounded-md bg-ink text-[13px] font-bold text-white">
        U
        <span className="absolute bottom-1 right-1 h-1 w-1 rounded-full bg-accent" />
      </span>
      <span>UGC Market</span>
    </Link>
  );
}
