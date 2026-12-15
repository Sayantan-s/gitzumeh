"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Loading } from "@/components/app/ui";
import { lastWorkspace } from "@/lib/workspace";

/**
 * The API's GitHub callback lands here (GITHUB_CONNECT_REDIRECT_URL). Hand the result to
 * the workspace's GitHub settings, which shows it.
 */
function Relay() {
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    const ws = lastWorkspace();
    router.replace(ws ? `/w/${ws}/settings?tab=github&${params.toString()}` : "/");
  }, [router, params]);
  return <Loading className="min-h-dvh" label="Finishing GitHub connection" />;
}

export default function GitHubCallbackRelay() {
  return (
    <Suspense fallback={<Loading className="min-h-dvh" />}>
      <Relay />
    </Suspense>
  );
}
