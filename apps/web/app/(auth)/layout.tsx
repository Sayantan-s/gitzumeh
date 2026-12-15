import { Wordmark } from "@/components/app/wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-6 py-16">
      {/* A faint activity grid behind the form: the product's one visual idea, at rest. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 mask-radial-fade opacity-60">
        <div className="absolute inset-0 bg-[radial-gradient(circle,color-mix(in_oklab,var(--activity)_22%,transparent)_1.5px,transparent_1.6px)] [background-size:20px_20px]" />
      </div>
      <div className="stagger relative w-full max-w-sm">
        <div style={{ "--d": "0ms" } as React.CSSProperties}>
          <Wordmark />
        </div>
        {children}
      </div>
    </main>
  );
}
