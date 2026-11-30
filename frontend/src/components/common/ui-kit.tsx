import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/format";

const TONES: Record<Tone, string> = {
  info: "border-blue-400/30 bg-blue-500/10 text-blue-300",
  success: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  warning: "border-amber-400/30 bg-amber-500/10 text-amber-300",
  danger: "border-rose-400/30 bg-rose-500/10 text-rose-300",
  muted: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  ai: "border-cyan-400/30 bg-cyan-500/10 text-cyan-300",
};

export function Pill({ tone = "info", children, className, testId }: { tone?: Tone; children: ReactNode; className?: string; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide", TONES[tone], className)}
    >
      {children}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between nx-rise">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-400/80">{eyebrow}</p>}
        <h1 className="font-heading text-2xl font-bold text-white sm:text-3xl" data-testid="page-title">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className={cn("rounded-2xl border border-[#1E2E48] bg-[#131D2E] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]", className)}
    >
      {children}
    </div>
  );
}

export function Empty({ title, hint, action, testId }: { title: string; hint?: string; action?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col items-start gap-2 rounded-2xl border border-dashed border-[#26354F] p-8">
      <p className="font-heading text-base font-semibold text-slate-200">{title}</p>
      {hint && <p className="max-w-md text-sm text-slate-400">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const nativeSelect =
  "h-9 w-full rounded-lg border border-input bg-[#101827] px-3 text-sm text-slate-100 outline-none transition-colors duration-150 focus:border-cyan-400";
