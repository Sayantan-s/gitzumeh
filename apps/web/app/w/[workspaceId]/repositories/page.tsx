"use client";

import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { FolderGit2, Lock, RefreshCw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/app/providers";
import { Empty, ErrorState, Loading, PageHeader, Surface, Tag } from "@/components/app/ui";
import { Button, ButtonLink } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Switch } from "@/components/motion/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Tooltip } from "@/components/motion/tooltip";
import { api, errorMessage, type Meta } from "@/lib/api";
import { relative } from "@/lib/format";
import type { Repository } from "@/lib/types";
import { useWorkspaceId, useWsKey, useWsPath } from "@/lib/workspace";

type Page = { data: Repository[]; meta: Meta };

export default function RepositoriesPage() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const path = useWsPath();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [scope, setScope] = useState<"all" | "tracked">("all");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const listKey = key("repositories", scope, q);
  const list = useInfiniteQuery({
    queryKey: listKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.page<Repository>(`/workspaces/${ws}/repositories`, {
        isSelected: scope === "tracked" ? true : undefined,
        search: q || undefined,
        cursor: pageParam,
        limit: 50,
      }),
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });

  // Optimistic: a switch must answer on the press, not after the round trip.
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Repository, "isSelected" | "aiAnalysisEnabled">> }) =>
      api.patch<Repository>(`/workspaces/${ws}/repositories/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: listKey });
      const prev = qc.getQueryData<InfiniteData<Page>>(listKey);
      qc.setQueryData<InfiniteData<Page>>(listKey, (d) =>
        d && { ...d, pages: d.pages.map((p) => ({ ...p, data: p.data.map((r) => (r.id === id ? { ...r, ...patch } : r)) })) },
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(listKey, ctx.prev);
      toast({ status: "error", title: "Couldn’t update repository", description: errorMessage(e) });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key("repositories") }),
  });

  const sync = useMutation({
    mutationFn: (repo: Repository) => api.post(`/workspaces/${ws}/repositories/${repo.id}/sync`, { syncType: "MANUAL" }),
    onSuccess: (_d, repo) => toast({ status: "success", title: "Sync started", description: repo.fullName }),
    onError: (e) => toast({ status: "error", title: "Couldn’t start sync", description: errorMessage(e) }),
  });

  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <>
      <PageHeader
        title="Repositories"
        description="Choose what DevTrack imports. Tracking and AI analysis are separate: you can track a repository without sending any of its code anywhere."
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs variant="segment" value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="tracked">Tracked</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input aria-label="Search repositories" placeholder="Search" leftIcon={<Search />} value={search} onChange={setSearch} className="w-full sm:w-64" />
      </div>

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.isPending ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty
          icon={<FolderGit2 />}
          title={q ? "No matches" : scope === "tracked" ? "Nothing tracked yet" : "No repositories found"}
          description={
            q || scope === "tracked"
              ? undefined
              : "Connect GitHub and install the DevTrack app on the repositories you want to include."
          }
          action={!q && scope === "all" ? <ButtonLink href={path("/settings?tab=github")}>Connect GitHub</ButtonLink> : undefined}
        />
      ) : (
        <Surface>
          <div className="hidden grid-cols-[1fr_auto_auto_2.5rem] items-center gap-6 border-b border-border px-5 py-2.5 sm:grid">
            <span className="eyebrow">Repository</span>
            <span className="eyebrow w-14 text-center">Track</span>
            <span className="eyebrow w-14 text-center">AI</span>
            <span />
          </div>
          {rows.map((r) => (
            <div
              key={r.id}
              className="grid grid-cols-[1fr_auto_auto_2.5rem] items-center gap-6 border-b border-border px-5 py-3.5 last:border-b-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <a href={r.htmlUrl} target="_blank" rel="noreferrer noopener" className="truncate font-medium text-foreground hover:underline">
                    {r.fullName}
                  </a>
                  {r.isPrivate ? <Lock aria-label="Private" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                  {r.isFork ? <Tag>Fork</Tag> : null}
                  {r.isArchived ? <Tag>Archived</Tag> : null}
                </div>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">
                  {[
                    r.pushedAt ? `Updated ${relative(r.pushedAt)}` : null,
                    r.isSelected ? `synced ${relative(r.lastSyncedAt)}` : r.description,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Not tracked"}
                </p>
              </div>
              <div className="flex w-14 justify-center">
                <Switch
                  checked={r.isSelected}
                  onCheckedChange={(v) => update.mutate({ id: r.id, patch: { isSelected: v } })}
                  ariaLabel={`Track ${r.fullName}`}
                />
              </div>
              <div className="flex w-14 justify-center">
                <Switch
                  checked={r.aiAnalysisEnabled}
                  disabled={!r.isSelected}
                  onCheckedChange={(v) => update.mutate({ id: r.id, patch: { aiAnalysisEnabled: v } })}
                  ariaLabel={`AI analysis for ${r.fullName}`}
                />
              </div>
              <div className="flex justify-end">
                {r.isSelected ? (
                  <Tooltip content="Sync now" asLabel>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={sync.isPending && sync.variables?.id === r.id}
                      onClick={() => sync.mutate(r)}
                    >
                      <RefreshCw className="size-4" />
                    </Button>
                  </Tooltip>
                ) : null}
              </div>
            </div>
          ))}
        </Surface>
      )}
      {list.hasNextPage ? (
        <div className="mt-6 flex justify-center">
          <Button variant="secondary" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            {list.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
