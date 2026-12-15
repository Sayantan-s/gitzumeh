"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Check, GitMerge } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { ErrorState, Loading, PageHeader, Section, Status, Surface } from "@/components/app/ui";
import { BarChart, BarChartLegend, BarChartPlot, BarChartTooltip } from "@/components/charts/bar-chart";
import {
  HeatCalendar,
  HeatCalendarGrid,
  HeatCalendarLegend,
  HeatCalendarTooltip,
} from "@/components/charts/heat-calendar";
import { api } from "@/lib/api";
import { useSession } from "@/lib/auth-client";
import { addDays, compact, relative, today } from "@/lib/format";
import type { Consent, GitHubAccounts, Heatmap, HeatmapDay, PullRequest, Repository, Rollup } from "@/lib/types";
import { useMe, useWorkspaceId, useWsKey, useWsPath } from "@/lib/workspace";

const WEEKS = 53;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function OverviewPage() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const path = useWsPath();
  const session = useSession();
  const me = useMe();
  const tz = me.data?.timezone;
  const end = today(tz);
  const year = Number(end.slice(0, 4));

  const accounts = useQuery({ queryKey: key("github-accounts"), queryFn: () => api.get<GitHubAccounts>(`/workspaces/${ws}/github/accounts`) });
  const selected = useQuery({
    queryKey: key("repositories", "selected-probe"),
    queryFn: () => api.page<Repository>(`/workspaces/${ws}/repositories`, { isSelected: true, limit: 1 }),
  });
  const consents = useQuery({
    queryKey: key("consents"),
    queryFn: () => api.get<{ consents: Consent[] }>(`/workspaces/${ws}/consents`),
  });
  const heat = useQuery({
    queryKey: key("heatmap", year, tz),
    enabled: Boolean(tz),
    queryFn: async () => {
      // The grid spans 53 weeks, so it reaches into last year.
      const [prev, curr] = await Promise.all(
        [year - 1, year].map((y) => api.get<Heatmap>(`/workspaces/${ws}/activity/heatmap`, { year: y, timezone: tz })),
      );
      return { coverage: curr!.coverage, days: [...prev!.days, ...curr!.days] };
    },
  });
  const monthly = useQuery({
    queryKey: key("monthly", year, tz),
    enabled: Boolean(tz),
    queryFn: () => api.get<Rollup>(`/workspaces/${ws}/activity/monthly`, { from: `${year}-01-01`, to: end, timezone: tz }),
  });
  const merged = useQuery({
    queryKey: key("pull-requests", "recent-merged"),
    queryFn: () =>
      api.get<PullRequest[]>(`/workspaces/${ws}/pull-requests`, { isMerged: true, sortBy: "mergedAtGithub", limit: 6 }),
  });

  const steps = [
    { done: (accounts.data?.accounts.length ?? 0) > 0, label: "Connect GitHub", detail: "Read-only access to your pull requests.", href: path("/settings?tab=github") },
    { done: (selected.data?.data.length ?? 0) > 0, label: "Choose repositories", detail: "Nothing is imported until you pick it.", href: path("/repositories") },
    { done: heat.data ? heat.data.coverage.status !== "NOT_SYNCED" : false, label: "Run the first sync", detail: "Pulls history for the selected repositories.", href: path("/settings?tab=github") },
    {
      done: consents.data?.consents.some((c) => c.current && c.scope.startsWith("PR_")) ?? false,
      label: "Allow AI analysis",
      detail: "Optional. Explains what each merged PR did.",
      href: path("/settings?tab=privacy"),
    },
  ];
  const setupLoaded = accounts.data && selected.data && consents.data && heat.data;
  const remaining = steps.filter((s) => !s.done).length;

  const name = (me.data?.displayName || session.data?.user.name || "").split(" ")[0];

  return (
    <>
      <PageHeader
        title={name ? `${greeting()}, ${name}` : greeting()}
        description={
          heat.data ? <CoverageLine status={heat.data.coverage.status} through={heat.data.coverage.completeThrough} /> : "Your engineering activity at a glance."
        }
      />

      {setupLoaded && remaining > 0 ? (
        <Section>
          <Surface className="p-2">
            <div className="flex items-baseline justify-between px-4 pb-1 pt-3">
              <p className="font-medium text-foreground">Get set up</p>
              <p className="eyebrow tabular">
                {steps.length - remaining} of {steps.length}
              </p>
            </div>
            <ol>
              {steps.map((s, i) => (
                <li key={s.label}>
                  <Link
                    href={s.href}
                    className="group flex items-center gap-4 rounded-xl px-4 py-3 transition-colors hover:bg-muted/70"
                  >
                    <span
                      className={
                        s.done
                          ? "grid size-6 shrink-0 place-items-center rounded-full bg-activity text-white"
                          : "grid size-6 shrink-0 place-items-center rounded-full border border-border-strong text-xs font-medium text-muted-foreground tabular"
                      }
                    >
                      {s.done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={s.done ? "block text-muted-foreground line-through decoration-border-strong" : "block font-medium text-foreground"}>
                        {s.label}
                      </span>
                      {!s.done ? <span className="block text-sm text-muted-foreground">{s.detail}</span> : null}
                    </span>
                    {!s.done ? <ArrowUpRight className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /> : null}
                  </Link>
                </li>
              ))}
            </ol>
          </Surface>
        </Section>
      ) : null}

      <Section title="Activity" description="The last twelve months, every commit, pull request and review.">
        {heat.isError ? (
          <ErrorState error={heat.error} onRetry={() => heat.refetch()} />
        ) : !heat.data ? (
          <Loading />
        ) : (
          <ActivityPanel days={heat.data.days} end={end} />
        )}
      </Section>

      <div className="grid gap-x-10 lg:grid-cols-[1.4fr_1fr]">
        <Section title={`${year} by month`}>
          {monthly.isError ? (
            <ErrorState error={monthly.error} onRetry={() => monthly.refetch()} />
          ) : !monthly.data ? (
            <Loading />
          ) : (
            <MonthlyChart rollup={monthly.data} />
          )}
        </Section>

        <Section
          title="Recently merged"
          action={
            <Link href={path("/pull-requests")} className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              View all
            </Link>
          }
        >
          {merged.isError ? (
            <ErrorState error={merged.error} onRetry={() => merged.refetch()} />
          ) : !merged.data ? (
            <Loading />
          ) : merged.data.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Merged pull requests appear here after a sync.</p>
          ) : (
            <ul className="-mx-3">
              {merged.data.map((pr) => (
                <li key={pr.id}>
                  <Link
                    href={path(`/pull-requests?pr=${pr.id}`)}
                    className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/70"
                  >
                    <GitMerge className="mt-0.5 size-4 shrink-0 text-activity" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{pr.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {pr.repository.fullName} #{pr.number} · {relative(pr.mergedAt)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}

function CoverageLine({ status, through }: { status: string; through: string | null }) {
  if (status === "NOT_SYNCED") return <>Nothing synced yet. Connect GitHub to start building your record.</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Status value={status} label={status === "COMPLETE" ? "Up to date" : "Partially synced"} />
      {through ? <span>Complete through {through}</span> : null}
    </span>
  );
}

function ActivityPanel({ days, end }: { days: HeatmapDay[]; end: string }) {
  const { values, max, totals } = useMemo(() => {
    const byDate = new Map(days.map((d) => [d.date, d]));
    // Same geometry as the grid: columns are weeks (Monday first), the last one holds `end`.
    const endDate = new Date(`${end}T00:00:00Z`);
    const mondayOffset = (endDate.getUTCDay() + 6) % 7;
    const start = addDays(end, -mondayOffset - (WEEKS - 1) * 7);
    let max = 0;
    const totals = { commits: 0, prsMerged: 0, reviews: 0, active: 0 };
    const counts = Array.from({ length: WEEKS }, (_, w) =>
      Array.from({ length: 7 }, (_, d) => {
        const date = addDays(start, w * 7 + d);
        const day = date > end ? undefined : byDate.get(date);
        const n = day?.eventCount ?? 0;
        if (day) {
          totals.commits += day.commits;
          totals.prsMerged += day.prsMerged;
          totals.reviews += day.reviews;
          if (n > 0) totals.active += 1;
        }
        max = Math.max(max, n);
        return n;
      }),
    );
    return { values: counts.map((w) => w.map((n) => (max ? n / max : 0))), max, totals };
  }, [days, end]);

  const stats = [
    { label: "Commits", value: totals.commits },
    { label: "Pull requests merged", value: totals.prsMerged },
    { label: "Reviews", value: totals.reviews },
    { label: "Active days", value: totals.active },
  ];

  return (
    <Surface className="p-6">
      <dl className="grid grid-cols-2 gap-6 pb-6 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label}>
            <dt className="eyebrow">{s.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground tabular">{compact.format(s.value)}</dd>
          </div>
        ))}
      </dl>
      <div className="-mx-2 overflow-x-auto px-2 pb-1 scrollbar-hide">
        <HeatCalendar
          unit="contributions"
          weeks={WEEKS}
          maxCount={Math.max(max, 1)}
          values={values}
          endDate={new Date(`${end}T00:00:00Z`)}
          color="var(--activity)"
        >
          <HeatCalendarGrid>
            <HeatCalendarTooltip />
          </HeatCalendarGrid>
          <HeatCalendarLegend />
        </HeatCalendar>
      </div>
    </Surface>
  );
}

function MonthlyChart({ rollup }: { rollup: Rollup }) {
  const months = rollup.periods.map((p) => MONTHS[Number(p.periodStart.slice(5, 7)) - 1]!);
  const series = [
    { id: "commits", name: "Commits", color: "var(--activity)", values: rollup.periods.map((p) => p.commits) },
    { id: "merged", name: "PRs merged", color: "oklch(62% 0.13 250)", values: rollup.periods.map((p) => p.prsMerged) },
    { id: "reviews", name: "Reviews", color: "oklch(72% 0.11 75)", values: rollup.periods.map((p) => p.reviews) },
  ];
  if (months.length === 0) return <p className="py-8 text-sm text-muted-foreground">No activity this year yet.</p>;
  return (
    <BarChart series={series} categories={months} layout="stacked" label="Monthly activity" formatValue={(v) => compact.format(v)}>
      <BarChartPlot height={220} />
      <BarChartTooltip />
      <BarChartLegend className="mt-3" />
    </BarChart>
  );
}
