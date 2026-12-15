"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Empty, Loading } from "@/components/app/ui";
import { Wordmark } from "@/components/app/wordmark";
import { ButtonLink } from "@/components/motion/button/base";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth-client";
import { rememberWorkspace } from "@/lib/workspace";

function Accept() {
  const params = useSearchParams();
  const token = params.get("token");
  const router = useRouter();
  const qc = useQueryClient();
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (session.isPending || !token || started.current) return;
    if (!session.data) {
      router.replace(`/sign-in?next=${encodeURIComponent(`/invitations/accept?token=${token}`)}`);
      return;
    }
    started.current = true;
    api
      .post<{ workspaceId?: string; id?: string }>("/invitations/accept", { token })
      .then(async (r) => {
        await qc.invalidateQueries({ queryKey: ["workspaces"] });
        const id = r?.workspaceId ?? r?.id;
        if (id) rememberWorkspace(id);
        router.replace(id ? `/w/${id}` : "/");
      })
      .catch((e) => setError(errorMessage(e)));
  }, [session.isPending, session.data, token, router, qc]);

  if (!token || error)
    return (
      <Empty
        title="This invitation can’t be used"
        description={error ?? "The link is missing its token. Ask for a new invitation."}
        action={<ButtonLink href="/" variant="secondary">Go to DevTrack</ButtonLink>}
      />
    );
  return <Loading label="Joining workspace" />;
}

export default function AcceptInvitationPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="view-enter w-full max-w-sm">
        <Link href="/" className="mb-8 inline-block">
          <Wordmark />
        </Link>
        <Suspense fallback={<Loading />}>
          <Accept />
        </Suspense>
      </div>
    </main>
  );
}
