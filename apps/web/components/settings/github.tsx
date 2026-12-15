"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, GitBranch, MoreHorizontal, RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, Avatar, ConfirmDialog, Empty, ErrorState, Loading, Section, Status, Surface } from "@/components/app/ui";
import { Button, ButtonLink } from "@/components/motion/button/base";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu";
import { api, errorMessage } from "@/lib/api";
import { relative } from "@/lib/format";
import type { GitHubAccount, GitHubAccounts, SyncJob } from "@/lib/types";
import { useWorkspaceId, useWsKey } from "@/lib/workspace";

const STAGE: Record<string, string> = {
  QUEUED: "Waiting to start",
  DISCOVERING_REPOSITORIES: "Finding repositories",
  FETCHING_PULL_REQUESTS: "Reading pull requests",
  FETCHING_DETAILS: "Reading details",
  FETCHING_COMMITS: "Reading commits",
  FETCHING_FILES: "Reading changed files",
  FETCHING_REVIEWS: "Reading reviews",
  NORMALIZING_ACTIVITY: "Building activity",
  FINALIZING: "Finishing up",
  DONE: "Done",
};

const CALLBACK_ERRORS: Record<string, string> = {
  access_denied: "You cancelled on GitHub. Nothing was connected.",
};

const running = (j: SyncJob) => j.status === "QUEUED" || j.status === "RUNNING";

export function GitHubPanel() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const announced = useRef(false);
  const [disconnecting, setDisconnecting] = useState<GitHubAccount | null>(null);

  // The OAuth round trip returns here with ?status=…; say what happened once, then clean the URL.
  useEffect(() => {
    const status = params.get("status");
    if (!status || announced.current) return;
    announced.current = true;
    if (status === "error") {
      const err = params.get("error") ?? "";
      toast({ status: "error", title: "GitHub wasn’t connected", description: CALLBACK_ERRORS[err] ?? err.replace(/_/g, " ") });
    } else {
      toast({ status: "success", title: status === "reconnected" ? "GitHub reconnected" : "GitHub connected", description: "Next, choose which repositories to track." });
    }
    router.replace(`${pathname}?tab=github`, { scroll: false });
  }, [params, pathname, router, toast]);

  const accounts = useQuery({ queryKey: key("github-accounts"), queryFn: () => api.get<GitHubAccounts>(`/workspaces/${ws}/github/accounts`) });
  const jobs = useQuery({
    queryKey: key("sync-jobs"),
    queryFn: () => api.get<SyncJob[]>(`/workspaces/${ws}/sync-jobs`, { limit: 6 }),
    refetchInterval: (q) => (q.state.data?.some(running) ? 2500 : false),
  });

  // When a sync settles, everything derived from it is stale.
  const wasRunning = useRef(false);
  useEffect(() => {
    const now = jobs.data?.some(running) ?? false;
    if (wasRunning.current && !now) void qc.invalidateQueries({ queryKey: ["ws", ws] });
    wasRunning.current = now;
  }, [jobs.data, qc, ws]);

  const connectUrl = (accountId?: string) =>
    `/api/v1/github/connect?workspaceId=${ws}${accountId ? `&accountId=${accountId}` : ""}`;

  async function sync(a: GitHubAccount) {
    const first = !jobs.data?.some((j) => j.githubAccountId === a.id && j.status === "COMPLETED");
    try {
      await api.post(`/workspaces/${ws}/github/accounts/${a.id}/sync`, { syncType: first ? "INITIAL" : "INCREMENTAL" });
      await qc.invalidateQueries({ queryKey: key("sync-jobs") });
    } catch (e) {
      toast({ status: "error", title: "Couldn’t start sync", description: errorMessage(e) });
      throw e;
    }
  }

  // Re-reads which repositories the GitHub App can see, e.g. after changing the installation.
  async function refreshRepositories(a: GitHubAccount) {
    try {
      await api.post(`/workspaces/${ws}/github/accounts/${a.id}/repositories/sync`);
      toast({ status: "success", title: "Refreshing repositories", description: "New ones appear under Repositories in a few seconds." });
      setTimeout(() => void qc.invalidateQueries({ queryKey: key("repositories") }), 4000);
    } catch (e) {
      toast({ status: "error", title: "Couldn’t refresh repositories", description: errorMessage(e) });
    }
  }

  async function validate(a: GitHubAccount) {
    try {
      await api.post(`/workspaces/${ws}/github/accounts/${a.id}/validate`);
      toast({ status: "success", title: "Connection works", description: `@${a.login}` });
    } catch (e) {
      toast({ status: "error", title: "Connection needs attention", description: errorMessage(e) });
    }
    await qc.invalidateQueries({ queryKey: key("github-accounts") });
  }

  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />;
  if (!accounts.data) return <Loading />;
  const { installUrl } = accounts.data;
  const active = accounts.data.accounts.filter((a) => a.status !== "DISCONNECTED");

  return (
    <div className="max-w-3xl">
      <Section
        title="Accounts"
        description="DevTrack reads pull requests, commits and reviews. It never writes to GitHub."
        action={
          active.length > 0 ? (
            <ButtonLink href={connectUrl()} variant="secondary" size="sm">
              Add account
            </ButtonLink>
          ) : undefined
        }
      >
        {active.length === 0 ? (
          <Surface>
            <Empty
              icon={<GitBranch />}
              title="Connect your GitHub account"
              description="You’ll approve read-only access on GitHub, then come straight back here."
              action={<ButtonLink href={connectUrl()}>Connect GitHub</ButtonLink>}
            />
          </Surface>
        ) : (
          <Surface>
            {active.map((a) => {
              const job = jobs.data?.find((j) => j.githubAccountId === a.id);
              return (
                <div key={a.id} className="flex items-center gap-4 border-b border-border px-5 py-4 last:border-b-0">
                  <Avatar name={a.login} src={a.avatarUrl} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{a.name ?? a.login}</span>
                      <Status value={a.status} label={a.status === "ACTIVE" ? "Connected" : undefined} />
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      @{a.login} · {job ? `last sync ${relative(job.completedAt ?? job.createdAt)}` : "never synced"}
                    </p>
                  </div>
                  {a.status === "REAUTH_REQUIRED" ? (
                    <ButtonLink href={connectUrl(a.id)} size="sm">
                      Reconnect
                    </ButtonLink>
                  ) : (
                    <ActionButton
                      variant="secondary"
                      size="sm"
                      icon={<RefreshCw className="size-3.5" />}
                      disabled={job ? running(job) : false}
                      loadingText="Starting"
                      successText="Started"
                      onAction={() => sync(a)}
                    >
                      Sync
                    </ActionButton>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger>
                      <button
                        type="button"
                        aria-label={`More for @${a.login}`}
                        className="grid size-9 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <MoreHorizontal className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem onSelect={() => refreshRepositories(a)}>Refresh repository list</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => validate(a)}>Check connection</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => (window.location.href = connectUrl(a.id))}>Reconnect</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem tone="destructive" onSelect={() => setDisconnecting(a)}>
                        Disconnect
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}
          </Surface>
        )}
      </Section>

      {installUrl && active.length > 0 ? (
        <Section title="Repository access" description="DevTrack only sees repositories where its GitHub App is installed.">
          <Surface className="flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="max-w-md text-sm text-muted-foreground">
              Install the app on an account or organization, pick repositories there, then sync here to discover them.
            </p>
            <a
              href={installUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground press transition-colors hover:bg-muted"
            >
              Manage on GitHub <ArrowUpRight className="size-3.5" />
            </a>
          </Surface>
        </Section>
      ) : null}

      {jobs.data && jobs.data.length > 0 ? (
        <Section title="Recent syncs">
          <Surface>
            {jobs.data.map((j) => (
              <SyncRow key={j.id} job={j} login={accounts.data!.accounts.find((a) => a.id === j.githubAccountId)?.login} />
            ))}
          </Surface>
        </Section>
      ) : null}

      <ConfirmDialog
        open={Boolean(disconnecting)}
        onOpenChange={(o) => !o && setDisconnecting(null)}
        title={`Disconnect @${disconnecting?.login ?? ""}?`}
        description="DevTrack stops syncing this account and deletes its stored tokens. Imported history stays until you delete it from Privacy."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          await api.del(`/workspaces/${ws}/github/accounts/${disconnecting!.id}`);
          await qc.invalidateQueries({ queryKey: key("github-accounts") });
          toast({ status: "success", title: "Disconnected", description: `@${disconnecting!.login}` });
        }}
      />
    </div>
  );
}

function SyncRow({ job, login }: { job: SyncJob; login?: string }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const p = job.progress ?? {};
  const total = p.reposTotal ?? 0;
  const done = (p.reposDone ?? 0) + (p.reposFailed ?? 0);
  const fraction = total > 0 ? Math.min(done / total, 1) : 0;
  const live = running(job);

  return (
    <div className="border-b border-border px-5 py-4 last:border-b-0">
      <div className="flex items-center gap-3">
        <Status value={job.status} label={live ? STAGE[job.stage ?? "QUEUED"] ?? "Running" : undefined} />
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {login ? `@${login} · ` : ""}
          {job.syncType.toLowerCase()} · {relative(job.startedAt ?? job.createdAt)}
        </span>
        <span className="text-sm text-muted-foreground tabular">
          {(p.prsProcessed ?? 0).toLocaleString()} PRs · {(p.commitsProcessed ?? 0).toLocaleString()} commits
        </span>
        {live ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await api.post(`/workspaces/${ws}/sync-jobs/${job.id}/cancel`);
              await qc.invalidateQueries({ queryKey: key("sync-jobs") });
            }}
          >
            Cancel
          </Button>
        ) : job.status === "FAILED" || job.status === "PARTIAL" ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await api.post(`/workspaces/${ws}/sync-jobs/${job.id}/retry`);
              await qc.invalidateQueries({ queryKey: key("sync-jobs") });
            }}
          >
            Retry
          </Button>
        ) : null}
      </div>
      {live && total > 0 ? (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          {/* scaleX, not width: the bar moves on the compositor while the page polls. */}
          <div
            className="h-full origin-left rounded-full bg-activity transition-transform duration-500 ease-out"
            style={{ transform: `scaleX(${fraction})` }}
          />
        </div>
      ) : null}
    </div>
  );
}
