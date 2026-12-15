"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, FileCode2, GitCommitHorizontal, GitMerge, GitPullRequest, GitPullRequestClosed, Search, Sparkles } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, Empty, ErrorState, Loading, PageHeader, Portal, Status, Tag } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { CopyButton } from "@/components/motion/copy-button";
import { Drawer } from "@/components/motion/drawer";
import { Input } from "@/components/motion/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { api, ApiError } from "@/lib/api";
import { CATEGORY_LABEL, compact, formatDate, relative } from "@/lib/format";
import type { Analysis, PullRequest } from "@/lib/types";
import { useWorkspaceId, useWsKey, useWsPath } from "@/lib/workspace";
import { cn } from "@/lib/utils";

type Filter = "all" | "merged" | "open" | "closed";
const FILTERS: Record<Filter, Record<string, string | boolean>> = {
  all: {},
  merged: { isMerged: true },
  open: { state: "OPEN" },
  closed: { state: "CLOSED", isMerged: false },
};

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function PullRequests() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get("pr");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());

  const list = useInfiniteQuery({
    queryKey: key("pull-requests", filter, q),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.page<PullRequest>(`/workspaces/${ws}/pull-requests`, {
        ...FILTERS[filter],
        search: q.length > 0 ? q : undefined,
        cursor: pageParam,
        limit: 30,
      }),
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (id) next.set("pr", id);
    else next.delete("pr");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  return (
    <>
      <PageHeader title="Pull requests" description="Everything you opened in the repositories you track." />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs variant="segment" value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="merged">Merged</TabsTrigger>
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="closed">Closed</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          aria-label="Search pull requests"
          placeholder="Search titles"
          leftIcon={<Search />}
          value={search}
          onChange={setSearch}
          className="w-full sm:w-64"
        />
      </div>

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty
          icon={<GitPullRequest />}
          title={q ? "No matches" : "No pull requests yet"}
          description={q ? "Try a different search." : "Select repositories and run a sync to import your pull requests."}
        />
      ) : (
        <>
          <ul className="-mx-3">
            {rows.map((pr) => (
              <li key={pr.id}>
                <PrRow pr={pr} onOpen={() => setOpen(pr.id)} active={pr.id === openId} />
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <div className="mt-6 flex justify-center">
              <Button variant="secondary" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            </div>
          ) : null}
        </>
      )}

      <Portal>
        <Drawer open={Boolean(openId)} onOpenChange={(o) => !o && setOpen(null)} ariaLabel="Pull request" className="w-full max-w-xl">
          {openId ? <PrDetail id={openId} /> : null}
        </Drawer>
      </Portal>
    </>
  );
}

function StateIcon({ pr, className }: { pr: PullRequest; className?: string }) {
  if (pr.isMerged) return <GitMerge className={cn("text-activity", className)} />;
  if (pr.state === "CLOSED") return <GitPullRequestClosed className={cn("text-muted-foreground", className)} />;
  return <GitPullRequest className={cn("text-[oklch(62%_0.13_250)]", className)} />;
}

function PrRow({ pr, onOpen, active }: { pr: PullRequest; onOpen: () => void; active: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-muted/70",
      )}
    >
      <StateIcon pr={pr} className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-foreground">{pr.title}</span>
        <span className="mt-0.5 block truncate text-sm text-muted-foreground">
          {pr.repository.fullName ?? "repository"} #{pr.number} · {pr.isMerged ? `merged ${relative(pr.mergedAt)}` : `opened ${relative(pr.createdAt)}`}
        </span>
      </span>
      <span className="hidden shrink-0 items-center gap-3 sm:flex">
        {pr.latestAnalysis?.category ? <Tag>{CATEGORY_LABEL[pr.latestAnalysis.category]}</Tag> : null}
        <span className="text-xs tabular">
          <span className="text-activity">+{compact.format(pr.additions)}</span>{" "}
          <span className="text-destructive">−{compact.format(pr.deletions)}</span>
        </span>
      </span>
    </button>
  );
}

interface PrFile {
  id: string;
  filename: string;
  status: string;
  additions: number;
  deletions: number;
}
interface PrCommit {
  id: string;
  sha: string;
  message: string;
  author: { name: string | null; login: string | null };
  committedAt: string | null;
}

function PrDetail({ id }: { id: string }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const path = useWsPath();
  const qc = useQueryClient();
  const { toast } = useToast();
  const base = `/workspaces/${ws}/pull-requests/${id}`;

  const pr = useQuery({ queryKey: key("pull-request", id), queryFn: () => api.get<PullRequest>(base) });
  const analysis = useQuery({
    queryKey: key("analysis", id),
    queryFn: () => api.get<Analysis>(`${base}/analysis`).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))),
    // Poll while the worker is on it; stop as soon as it settles.
    refetchInterval: (q) => (q.state.data && ["PENDING", "PROCESSING"].includes(q.state.data.status) ? 3000 : false),
  });
  const files = useQuery({ queryKey: key("pr-files", id), queryFn: () => api.get<PrFile[]>(`${base}/files`, { limit: 100 }) });
  const commits = useQuery({ queryKey: key("pr-commits", id), queryFn: () => api.get<PrCommit[]>(`${base}/commits`, { limit: 100 }) });

  async function analyze(again: boolean) {
    try {
      await api.post(`${base}/${again ? "reanalyze" : "analyze"}`, { analysisMode: "DIFF_AND_METADATA" });
      await qc.invalidateQueries({ queryKey: key("analysis", id) });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      toast({
        status: "error",
        title:
          code === "CONSENT_REQUIRED"
            ? "AI analysis needs your consent"
            : code === "REPOSITORY_AI_DISABLED"
              ? "AI analysis is off for this repository"
              : "Couldn’t start analysis",
        description: e instanceof Error ? e.message : undefined,
        action:
          code === "CONSENT_REQUIRED"
            ? { label: "Review consent", onClick: () => (window.location.href = path("/settings?tab=privacy")) }
            : code === "REPOSITORY_AI_DISABLED"
              ? { label: "Open repositories", onClick: () => (window.location.href = path("/repositories")) }
              : undefined,
      });
      throw e;
    }
  }

  if (pr.isError) return <div className="p-6"><ErrorState error={pr.error} /></div>;
  if (!pr.data) return <Loading className="min-h-80" />;
  const p = pr.data;
  const a = analysis.data;
  const busy = a && ["PENDING", "PROCESSING"].includes(a.status);

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="px-6 pb-5 pt-7">
        <p className="eyebrow flex items-center gap-1.5">
          <StateIcon pr={p} className="size-3.5" />
          {p.repository.fullName} #{p.number}
        </p>
        <h2 className="title mt-2 pr-8 text-foreground">{p.title}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{p.author.login}</span>
          <span>{p.isMerged ? `Merged ${formatDate(p.mergedAt)}` : `Opened ${formatDate(p.createdAt)}`}</span>
          <span className="tabular">
            <span className="text-activity">+{p.additions.toLocaleString()}</span> <span className="text-destructive">−{p.deletions.toLocaleString()}</span>
          </span>
          <a href={p.htmlUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
            GitHub <ArrowUpRight className="size-3.5" />
          </a>
        </div>
      </div>

      <Tabs defaultValue="analysis" variant="underline" className="px-6">
        <TabsList>
          <TabsTrigger value="analysis">Analysis</TabsTrigger>
          <TabsTrigger value="files">Files {files.data ? <span className="ml-1 text-muted-foreground tabular">{files.data.length}</span> : null}</TabsTrigger>
          <TabsTrigger value="commits">Commits {commits.data ? <span className="ml-1 text-muted-foreground tabular">{commits.data.length}</span> : null}</TabsTrigger>
        </TabsList>

        <TabsContent value="analysis" className="py-6">
          {analysis.isPending ? (
            <Loading />
          ) : analysis.isError ? (
            <ErrorState error={analysis.error} />
          ) : !a ? (
            <Empty
              icon={<Sparkles />}
              title="Not analyzed yet"
              description="DevTrack can explain what this change did, using redacted diff excerpts. Requires your consent and AI enabled for the repository."
              action={<ActionButton onAction={() => analyze(false)} loadingText="Queuing" successText="Queued">Analyze</ActionButton>}
            />
          ) : busy ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Status value={a.status} label={a.status === "PENDING" ? "Queued" : "Analyzing"} />
              <p className="text-sm text-muted-foreground">This usually takes under a minute. You can close this panel.</p>
            </div>
          ) : a.status !== "COMPLETED" ? (
            <Empty
              title={a.status === "SKIPPED" ? "Analysis was skipped" : "Analysis failed"}
              description={a.errorCode ? `Reason: ${a.errorCode.toLowerCase().replace(/_/g, " ")}` : undefined}
              action={<ActionButton onAction={() => analyze(true)} loadingText="Queuing" successText="Queued">Try again</ActionButton>}
            />
          ) : (
            <AnalysisView a={a} onReanalyze={() => analyze(true)} />
          )}
        </TabsContent>

        <TabsContent value="files" className="py-4">
          {!files.data ? (
            <Loading />
          ) : (
            <ul>
              {files.data.map((f) => (
                <li key={f.id} className="flex items-center gap-3 border-b border-border py-2.5 text-sm last:border-b-0">
                  <FileCode2 className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{f.filename}</span>
                  <span className="shrink-0 text-xs tabular">
                    <span className="text-activity">+{f.additions}</span> <span className="text-destructive">−{f.deletions}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="commits" className="py-4">
          {!commits.data ? (
            <Loading />
          ) : (
            <ul>
              {commits.data.map((c) => (
                <li key={c.id} className="flex items-start gap-3 border-b border-border py-2.5 text-sm last:border-b-0">
                  <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">{c.message.split("\n")[0]}</span>
                    <span className="block text-xs text-muted-foreground">
                      <span className="font-mono">{c.sha.slice(0, 7)}</span> · {c.author.login ?? c.author.name} · {relative(c.committedAt)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function AnalysisView({ a, onReanalyze }: { a: Analysis; onReanalyze: () => Promise<unknown> }) {
  return (
    <div className="flex flex-col gap-6 text-[15px]">
      <div className="flex flex-wrap items-center gap-2">
        {a.category ? <Tag>{CATEGORY_LABEL[a.category]}</Tag> : null}
        {a.confidence !== null ? <Tag>{Math.round(a.confidence * 100)}% confidence</Tag> : null}
        {a.mode === "METADATA_ONLY" ? <Tag>Metadata only</Tag> : null}
      </div>
      {a.summary ? <p className="text-foreground">{a.summary}</p> : null}
      {a.problem ? (
        <div>
          <h3 className="eyebrow">Problem</h3>
          <p className="mt-1 text-foreground">{a.problem}</p>
        </div>
      ) : null}
      {a.implementation.length > 0 ? (
        <div>
          <h3 className="eyebrow">What changed</h3>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-foreground marker:text-muted-foreground">
            {a.implementation.map((step, i) => (
              <li key={i}>{typeof step === "string" ? step : step.description}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {a.impact?.description ? (
        <div>
          <h3 className="eyebrow">Impact {a.impact.verified ? "· verified" : "· not verified"}</h3>
          <p className="mt-1 text-foreground">{a.impact.description}</p>
        </div>
      ) : null}
      {a.technologies.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {a.technologies.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </div>
      ) : null}
      {a.resumeBullet ? (
        <div className="rounded-2xl bg-muted/70 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="eyebrow">Resume bullet</h3>
            <CopyButton value={a.resumeBullet} />
          </div>
          <p className="mt-1.5 text-foreground">{a.resumeBullet}</p>
        </div>
      ) : null}
      {a.limitations && a.limitations.length > 0 ? (
        <p className="text-sm text-muted-foreground">Limitations: {a.limitations.join(" ")}</p>
      ) : null}
      <div className="flex items-center justify-between border-t border-border pt-4 text-sm text-muted-foreground">
        <span>Analyzed {relative(a.analyzedAt)}</span>
        <ActionButton variant="ghost" size="sm" onAction={onReanalyze} loadingText="Queuing" successText="Queued">
          Re-analyze
        </ActionButton>
      </div>
    </div>
  );
}

export default function PullRequestsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PullRequests />
    </Suspense>
  );
}

