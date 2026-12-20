/**
 * A vertical ad as the pipeline delivers it: portrait footage, burned-in captions,
 * product card and the mandatory "AI-generated" label. Decorative preview, not a real ad.
 */
export function PhoneAd({
  src,
  name,
  caption,
  product,
  className = "",
}: {
  src?: string;
  name: string;
  caption: string;
  product: string;
  className?: string;
}) {
  return (
    <figure
      className={`relative aspect-[9/19] w-full overflow-hidden rounded-[2.2rem] border-[6px] border-white/10 bg-night-2 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] ring-1 ring-white/10 ${className}`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store; not in next/image config
        <img src={src} alt={`${name}, AI creator`} className="absolute inset-0 h-full w-full object-cover object-top" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />

      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3 text-[11px] font-medium text-white">
        <span className="flex min-w-0 items-center gap-2">
          <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full ring-2 ring-white/70">
            {src && (
              // eslint-disable-next-line @next/next/no-img-element -- remote LOAR file store
              <img src={src} alt="" className="h-full w-full object-cover object-top" />
            )}
          </span>
          <span className="truncate">{name}</span>
        </span>
        <span title="AI-generated" className="shrink-0 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold tracking-wider backdrop-blur">AI</span>
      </div>

      <figcaption className="absolute inset-x-0 bottom-0 space-y-3 p-3">
        <p className="mx-auto w-fit max-w-[92%] rounded-md bg-white px-2.5 py-1 text-balance text-center text-[13px] font-extrabold leading-snug text-night">
          {caption}
        </p>
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/12 p-2 text-white ring-1 ring-white/20 backdrop-blur-md">
          <div className="min-w-0 text-[11px] leading-tight">
            <p className="truncate font-semibold">{product}</p>
            <p className="text-white/65">Sponsored</p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-bold">Shop</span>
        </div>
      </figcaption>
    </figure>
  );
}
