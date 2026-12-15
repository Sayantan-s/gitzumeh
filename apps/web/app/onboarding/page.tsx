"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Loading } from "@/components/app/ui";
import { Wordmark } from "@/components/app/wordmark";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { Input } from "@/components/motion/input";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth-client";
import type { Workspace } from "@/lib/types";
import { rememberWorkspace } from "@/lib/workspace";

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export default function OnboardingPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const session = useSession();
  const [name, setName] = useState("");
  const [state, setState] = useState<ButtonState>("idle");
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!session.isPending && !session.data) router.replace("/sign-in");
  }, [session.isPending, session.data, router]);

  useEffect(() => {
    const first = session.data?.user.name?.split(" ")[0];
    if (first) setName((n) => n || `${first}’s work`);
  }, [session.data]);

  if (!session.data) return <Loading className="min-h-dvh" />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give it a name.");
    setState("loading");
    try {
      const ws = await api.post<Workspace>("/workspaces", { name: name.trim() });
      await qc.invalidateQueries({ queryKey: ["workspaces"] });
      rememberWorkspace(ws.id);
      setState("success");
      router.replace(`/w/${ws.id}?welcome=1`);
    } catch (err) {
      setState("error");
      setError(errorMessage(err));
      setTimeout(() => setState("idle"), 1200);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center px-6 py-16">
      <div className="stagger w-full max-w-sm">
        <div style={d(0)}>
          <Wordmark />
        </div>
        <div className="mt-10" style={d(60)}>
          <p className="eyebrow">Step 1 of 3</p>
          <h1 className="display mt-2 text-foreground">Name your workspace</h1>
          <p className="mt-2 text-muted-foreground">
            A workspace holds your GitHub connections, pull requests and everything DevTrack writes about them.
            You can invite teammates later.
          </p>
        </div>
        <form onSubmit={submit} className="mt-8" style={d(110)}>
          <Input
            label="Workspace name"
            value={name}
            onChange={(v) => {
              setName(v);
              setError(undefined);
            }}
            error={error}
            reserveErrorLine
            autoFocus
          />
          <StatefulButton type="submit" state={state} size="lg" className="mt-3 w-full" loadingText="Creating" successText="Created">
            Continue
          </StatefulButton>
        </form>
      </div>
    </main>
  );
}
