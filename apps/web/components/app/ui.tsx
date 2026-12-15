"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "@/components/motion/alert";
import { AnimatedBadge } from "@/components/motion/animated-badge";
import { Button } from "@/components/motion/button/base";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { CenterMorphModal, CenterMorphModalContent } from "@/components/motion/center-morph-modal";
import { Loader } from "@/components/motion/loader";
import { errorMessage } from "@/lib/api";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/* Layout                                                                     */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-4">
      <div className="min-w-0 max-w-2xl">
        <h1 className="display text-foreground">{title}</h1>
        {description ? <p className="mt-2 text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("py-6", className)}>
      {title ? (
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="title text-foreground">{title}</h2>
            {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A quiet raised surface: separated by a hairline and a soft shadow, not a heavy border. */
export function Surface({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card/60 shadow-[0_1px_2px_rgb(0_0_0/0.04)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4 border-b border-border px-5 py-4 last:border-b-0", className)}>
      {children}
    </div>
  );
}

/** Renders into <body>, out of any transformed ancestor that would trap fixed overlays. */
export function Portal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}

/* -------------------------------------------------------------------------- */
/* States                                                                     */
/* -------------------------------------------------------------------------- */

export function Loading({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("grid min-h-40 place-items-center text-muted-foreground", className)}>
      <Loader variant="spinner" size={20} label={label} />
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertIcon />
      <AlertContent>
        <AlertTitle>Couldn’t load this</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </AlertContent>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </Alert>
  );
}

export function Empty({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon ? (
        <div className="mb-4 grid size-11 place-items-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5">
          {icon}
        </div>
      ) : null}
      <p className="font-medium text-foreground">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Small pieces                                                               */
/* -------------------------------------------------------------------------- */

type Tone = "info" | "success" | "warning" | "loading" | "neutral" | "danger";

const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: "success",
  COMPLETED: "success",
  COMPLETE: "success",
  APPROVED: "success",
  GRANTED: "success",
  MERGED: "success",
  QUEUED: "loading",
  RUNNING: "loading",
  PENDING: "loading",
  PROCESSING: "loading",
  GENERATING: "loading",
  READY: "success",
  DRAFT: "neutral",
  PARTIAL: "warning",
  SUGGESTED: "info",
  OPEN: "info",
  REAUTH_REQUIRED: "warning",
  NOT_SYNCED: "neutral",
  FAILED: "danger",
  REJECTED: "neutral",
  REVOKED: "neutral",
  CANCELLED: "neutral",
  SKIPPED: "neutral",
  DISCONNECTED: "neutral",
  CLOSED: "neutral",
};

const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function Status({ value, label }: { value: string; label?: string }) {
  return (
    <AnimatedBadge size="sm" status={STATUS_TONE[value] ?? "neutral"}>
      {label ?? pretty(value)}
    </AnimatedBadge>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs font-medium text-muted-foreground">
      {children}
    </span>
  );
}

export function Avatar({ name, src, size = 28 }: { name: string; src?: string | null; size?: number }) {
  return src ? (
    // Avatars come from GitHub's CDN; next/image would need remotePatterns for one 28px circle.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full bg-muted" />
  ) : (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="grid shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground"
    >
      {initials(name) || "?"}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * A button whose label morphs through loading → success/error. Returns to idle on its own,
 * so a repeat press is never blocked by a lingering success state.
 */
export function ActionButton({
  onAction,
  children,
  loadingText,
  successText,
  variant = "primary",
  size = "md",
  disabled,
  className,
  icon,
}: {
  onAction: () => Promise<unknown>;
  children: ReactNode;
  loadingText?: string;
  successText?: string;
  variant?: "primary" | "secondary" | "outline" | "ghost";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  className?: string;
  icon?: ReactNode;
}) {
  const [state, setState] = useState<ButtonState>("idle");
  return (
    <StatefulButton
      state={state}
      variant={variant}
      size={size}
      className={className}
      icon={icon}
      disabled={disabled}
      loadingText={loadingText}
      successText={successText ?? "Done"}
      errorText="Failed"
      onClick={async () => {
        if (state === "loading") return;
        setState("loading");
        try {
          await onAction();
          setState("success");
        } catch {
          setState("error");
        } finally {
          setTimeout(() => setState("idle"), 1400);
        }
      }}
    >
      {children}
    </StatefulButton>
  );
}

/** Confirmation only for destructive, irreversible actions. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <CenterMorphModal open={open} onOpenChange={onOpenChange}>
      <CenterMorphModalContent ariaLabel={title} className="max-w-sm">
        <div className="p-7">
          <h2 className="title pr-8 text-foreground">{title}</h2>
          <div className="mt-2 text-sm text-muted-foreground">{description}</div>
          <div className="mt-7 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              className="bg-destructive text-white"
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                  onOpenChange(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </CenterMorphModalContent>
    </CenterMorphModal>
  );
}

/** Multi-line field matching the beUI Input's label and focus treatment. */
export function TextArea({
  label,
  value,
  onChange,
  rows = 3,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5 pb-4">
      <span className="px-1 text-sm font-medium text-foreground">{label}</span>
      <textarea
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="resize-none rounded-xl border border-border bg-card px-3.5 py-2.5 text-[15px] text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-border-strong focus:ring-4 focus:ring-ring/10"
      />
      {hint ? <span className="px-1 text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
