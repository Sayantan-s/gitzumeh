"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Loading } from "@/components/app/ui";
import { useSession } from "@/lib/auth-client";
import { lastWorkspace, useWorkspaces } from "@/lib/workspace";

/** Routes to the right place: sign in, create a first workspace, or the last one used. */
export default function Home() {
  const router = useRouter();
  const session = useSession();
  const signedIn = Boolean(session.data);
  const workspaces = useWorkspaces(signedIn);

  useEffect(() => {
    if (session.isPending) return;
    if (!session.data) return router.replace("/sign-in");
    if (!workspaces.data) return;
    if (workspaces.data.length === 0) return router.replace("/onboarding");
    const last = lastWorkspace();
    const target = workspaces.data.find((w) => w.id === last) ?? workspaces.data[0]!;
    router.replace(`/w/${target.id}`);
  }, [session.isPending, session.data, workspaces.data, router]);

  return <Loading className="min-h-dvh" />;
}
