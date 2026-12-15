"use client";

import { useQuery } from "@tanstack/react-query";
import { ErrorState, Loading, Section, Surface } from "@/components/app/ui";
import { api } from "@/lib/api";
import { compact, formatDate } from "@/lib/format";
import type { Usage } from "@/lib/types";
import { useWorkspaceId, useWsKey } from "@/lib/workspace";

export function UsagePanel() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const usage = useQuery({ queryKey: key("usage"), queryFn: () => api.get<Usage>(`/workspaces/${ws}/usage`) });

  if (usage.isError) return <ErrorState error={usage.error} onRetry={() => usage.refetch()} />;
  if (!usage.data) return <Loading />;
  const u = usage.data;
  const share = u.monthlyTokenLimit > 0 ? Math.min(u.totalTokens / u.monthlyTokenLimit, 1) : 0;
  const near = share >= 0.8;

  return (
    <div className="max-w-3xl">
      <Section title="AI usage this month" description={`Since ${formatDate(u.periodStart)}. Resets on the 1st.`}>
        <Surface className="p-6">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-3xl font-semibold tracking-[-0.02em] text-foreground tabular">
              {compact.format(u.totalTokens)}
              <span className="ml-1.5 text-base font-normal text-muted-foreground">of {compact.format(u.monthlyTokenLimit)} tokens</span>
            </p>
            <p className="text-sm text-muted-foreground tabular">{Math.round(share * 100)}%</p>
          </div>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <div
              className={near ? "h-full origin-left rounded-full bg-warning" : "h-full origin-left rounded-full bg-activity"}
              style={{ transform: `scaleX(${share})` }}
            />
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4">
            {[
              ["Requests", u.requests.toLocaleString()],
              ["Input tokens", compact.format(u.inputTokens)],
              ["Output tokens", compact.format(u.outputTokens)],
              ["Estimated cost", `$${u.estimatedCostUsd.toFixed(2)}`],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="eyebrow">{label}</dt>
                <dd className="mt-1 text-lg font-semibold text-foreground tabular">{value}</dd>
              </div>
            ))}
          </dl>
          {near ? (
            <p className="mt-6 text-sm text-muted-foreground">
              Close to the monthly limit. New analyses pause when it’s reached; nothing already written is affected.
            </p>
          ) : null}
        </Surface>
      </Section>
    </div>
  );
}
