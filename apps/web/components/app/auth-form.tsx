"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties, type FormEvent } from "react";
import { Alert, AlertContent, AlertDescription, AlertIcon } from "@/components/motion/alert";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { Input } from "@/components/motion/input";
import { PasswordReveal } from "@/components/motion/password-reveal";
import { api } from "@/lib/api";
import { signIn, signUp } from "@/lib/auth-client";
import { localTimezone } from "@/lib/format";

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;
const MIN_PASSWORD = 10;

export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const isSignUp = mode === "sign-up";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [state, setState] = useState<ButtonState>("idle");
  const [error, setError] = useState<string | null>(null);

  // Validate a field only once it has been left, never while someone is still typing it.
  const errors = {
    name: isSignUp && touched.name && !name.trim() ? "Tell us what to call you." : undefined,
    email: touched.email && !/^\S+@\S+\.\S+$/.test(email) ? "Enter a valid email address." : undefined,
    password:
      isSignUp && touched.password && password.length < MIN_PASSWORD
        ? `Use at least ${MIN_PASSWORD} characters.`
        : undefined,
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched({ name: true, email: true, password: true });
    if ((isSignUp && !name.trim()) || !/^\S+@\S+\.\S+$/.test(email) || (isSignUp && password.length < MIN_PASSWORD) || !password) return;
    setError(null);
    setState("loading");
    const result = isSignUp
      ? await signUp.email({ name: name.trim(), email, password })
      : await signIn.email({ email, password });
    if (result.error) {
      setState("error");
      setError(result.error.message ?? "That didn’t work. Try again.");
      setTimeout(() => setState("idle"), 1200);
      return;
    }
    if (isSignUp) await api.patch("/me", { timezone: localTimezone() }).catch(() => undefined);
    setState("success");
    // Only same-app paths: an open redirect through ?next would be a phishing aid.
    const next = new URLSearchParams(window.location.search).get("next");
    router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  }

  return (
    <>
      <div className="mt-10" style={d(60)}>
        <h1 className="display text-foreground">{isSignUp ? "Create your account" : "Welcome back"}</h1>
        <p className="mt-2 text-muted-foreground">
          {isSignUp
            ? "Turn your pull requests into a record of what you built."
            : "Sign in to pick up where you left off."}
        </p>
      </div>

      <form onSubmit={submit} noValidate className="mt-8 flex flex-col gap-1" style={d(110)}>
        {isSignUp ? (
          <Input
            label="Name"
            name="name"
            autoComplete="name"
            value={name}
            onChange={setName}
            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
            error={errors.name}
            reserveErrorLine
          />
        ) : null}
        <Input
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@company.com"
          value={email}
          onChange={setEmail}
          onBlur={() => setTouched((t) => ({ ...t, email: true }))}
          error={errors.email}
          reserveErrorLine
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="px-1 text-sm font-medium text-foreground">
            Password
          </label>
          <PasswordReveal
            id="password"
            name="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            value={password}
            onValueChange={setPassword}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
            inputClassName="h-11 pl-4 text-[15px]"
          />
          <p id="password-error" className="min-h-4 px-1 text-xs text-destructive">
            {errors.password ?? (isSignUp && !touched.password ? <span className="text-muted-foreground">At least {MIN_PASSWORD} characters.</span> : null)}
          </p>
        </div>

        {error ? (
          <Alert variant="destructive" className="mt-2">
            <AlertIcon />
            <AlertContent>
              <AlertDescription>{error}</AlertDescription>
            </AlertContent>
          </Alert>
        ) : null}

        <StatefulButton
          type="submit"
          state={state}
          size="lg"
          className="mt-4 w-full"
          loadingText={isSignUp ? "Creating account" : "Signing in"}
          successText="Welcome"
          errorText="Try again"
        >
          {isSignUp ? "Create account" : "Sign in"}
        </StatefulButton>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground" style={d(150)}>
        {isSignUp ? "Already have an account? " : "New to DevTrack? "}
        <Link
          href={isSignUp ? "/sign-in" : "/sign-up"}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </>
  );
}
