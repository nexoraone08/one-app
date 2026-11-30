import { useId } from "react";
import { cn } from "@/lib/utils";

/** Geometric "N" built from three connected nodes — integration, technology, connection. */
export function LogoMark({ className }: { className?: string }) {
  // Unique per instance: a shared id breaks when the first SVG sits inside a hidden element.
  const gid = `nx-g-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 48 48" className={cn("h-9 w-9", className)} aria-hidden="true" data-testid="logo-mark">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="12" fill="#0B0F19" stroke={`url(#${gid})`} strokeOpacity="0.5" />
      <path d="M14 34 V14 L34 34 V14" fill="none" stroke={`url(#${gid})`} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 14 L34 34" fill="none" stroke="#F1F5F9" strokeOpacity="0.25" strokeWidth="1" className="nx-circuit" />
      <circle cx="14" cy="34" r="3.2" fill="#2563EB" />
      <circle cx="14" cy="14" r="2.4" fill="#F1F5F9" />
      <circle cx="34" cy="34" r="2.4" fill="#F1F5F9" />
      <circle cx="34" cy="14" r="3.2" fill="#06B6D4" className="nx-glow" />
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)} data-testid="brand-logo">
      <LogoMark />
      {!compact && (
        <div className="flex items-center gap-1.5">
          <span className="font-heading text-[1.15rem] font-extrabold tracking-[0.08em] text-white">NEXORA</span>
          <span className="rounded-full border border-cyan-400/40 bg-cyan-400/10 px-1.5 py-0.5 font-heading text-[0.62rem] font-bold tracking-[0.2em] text-cyan-300">
            ONE
          </span>
        </div>
      )}
    </div>
  );
}
