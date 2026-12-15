import { cn } from "@/lib/utils";

/** Four cells of an activity grid, filling in — the mark doubles as the product's idea. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={cn("size-5", className)}>
      <rect x="1" y="1" width="8" height="8" rx="2.4" fill="var(--activity)" opacity="0.35" />
      <rect x="11" y="1" width="8" height="8" rx="2.4" fill="var(--activity)" opacity="0.6" />
      <rect x="1" y="11" width="8" height="8" rx="2.4" fill="var(--activity)" opacity="0.8" />
      <rect x="11" y="11" width="8" height="8" rx="2.4" fill="var(--activity)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Mark />
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">DevTrack</span>
    </div>
  );
}
