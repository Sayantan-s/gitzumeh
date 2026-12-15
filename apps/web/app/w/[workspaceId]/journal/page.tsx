"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Pencil, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, Empty, ErrorState, Loading, PageHeader, Status, Surface, Tag, TextArea } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { Input } from "@/components/motion/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/motion/select";
import { api, ApiError, errorMessage } from "@/lib/api";
import { addDays, formatShort, localTimezone, relative, today } from "@/lib/format";
import type { PeriodType, Summary } from "@/lib/types";
import { useMe, useWorkspaceId, useWsKey, useWsPath } from "@/lib/workspace";
import { cn } from "@/lib/utils";

interface Preset {
  id: string;
  label: string;
  periodType: PeriodType;
  start: string;
  end: string;
}

/** Calendar periods the API accepts, computed in the user's timezone. */
function presets(tz: string): Preset[] {
  const t = today(tz);
  const d = new Date(`${t}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const iso = (dt: Date) => dt.toISOString().slice(0, 10);
  const monday = addDays(t, -((d.getUTCDay() + 6) % 7));
  const q = Math.floor(m / 3);
  return [
    { id: "this-week", label: "This week", periodType: "WEEKLY", start: monday, end: addDays(monday, 6) },
    { id: "last-week", label: "Last week", periodType: "WEEKLY", start: addDays(monday, -7), end: addDays(monday, -1) },
    { id: "this-month", label: "This month", periodType: "MONTHLY", start: iso(new Date(Date.UTC(y, m, 1))), end: iso(new Date(Date.UTC(y, m + 1, 0))) },
    { id: "last-month", label: "Last month", periodType: "MONTHLY", start: iso(new Date(Date.UTC(y, m - 1, 1))), end: iso(new Date(Date.UTC(y, m, 0))) },
    { id: "this-quarter", label: "This quarter", periodType: "QUARTERLY", start: iso(new Date(Date.UTC(y, q * 3, 1))), end: iso(new Date(Date.UTC(y, q * 3 + 3, 0))) },
    { id: "last-quarter", label: "Last quarter", periodType: "QUARTERLY", start: iso(new Date(Date.UTC(y, q * 3 - 3, 1))), end: iso(new Date(Date.UTC(y, q * 3, 0))) },
    { id: "this-year", label: "This year", periodType: "YEARLY", start: `${y}-01-01`, end: `${y}-12-31` },
  ];
}

const isBusy = (s: Summary) => s.status === "QUEUED" || s.status === "PROCESSING";
const PERIOD: Record<PeriodType, string> = { DAILY: "Day", WEEKLY: "Week", MONTHLY: "Month", QUARTERLY: "Quarter", YEARLY: "Year" };

export default function JournalPage() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const path = useWsPath();
  const qc = useQueryClient();
  const { toast } = useToast();
  const tz = useMe().data?.timezone ?? localTimezone();
  const options = useMemo(() => presets(tz), [tz]);
  const [preset, setPreset] = useState("last-week");
  const [selected, setSelected] = useState<string | null>(null);

  const list = useQuery({
    queryKey: key("journal"),
    queryFn: () => api.get<Summary[]>(`/workspaces/${ws}/journal`, { limit: 50 }),
    refetchInterval: (q) => (q.state.data?.some(isBusy) ? 3000 : false),
  });

  const current = list.data?.find((s) => s.id === selected) ?? list.data?.[0] ?? null;

  async function generate() {
    const p = options.find((o) => o.id === preset)!;
    try {
      const s = await api.post<{ summaryId: string }>(`/workspaces/${ws}/journal/generate`, {
        periodType: p.periodType,
        periodStart: p.start,
        periodEnd: p.end,
        timezone: tz,
      });
      await qc.invalidateQueries({ queryKey: key("journal") });
      if (s?.summaryId) setSelected(s.summaryId);
    } catch (e) {
      const consent = e instanceof ApiError && e.code === "CONSENT_REQUIRED";
      toast({
        status: "error",
        title: consent ? "Journal generation needs your consent" : "Couldn’t generate",
        description: errorMessage(e),
        action: consent ? { label: "Review consent", onClick: () => (window.location.href = path("/settings?tab=privacy")) } : undefined,
      });
      throw e;
    }
  }

  return (
    <>
      <PageHeader
        title="Journal"
        description="Plain-language summaries of what you worked on, written from your activity and validated analyses."
        actions={
          <div className="flex items-center gap-2">
            <Select value={preset} onValueChange={setPreset} className="w-40">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ActionButton onAction={generate} loadingText="Queuing" successText="Queued">
              Generate
            </ActionButton>
          </div>
        }
      />

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty icon={<BookOpen />} title="No entries yet" description="Pick a period and generate your first summary." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
          <nav aria-label="Journal entries" className="-mx-2 flex flex-col gap-0.5">
            {list.data.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelected(s.id)}
                aria-current={current?.id === s.id ? "true" : undefined}
                className={cn(
                  "flex flex-col rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/70",
                  current?.id === s.id && "bg-muted",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {formatShort(s.periodStart)} – {formatShort(s.periodEnd)}
                  </span>
                  {isBusy(s) || s.status === "FAILED" ? <Status value={s.status} label={s.status === "FAILED" ? "Failed" : "Writing"} /> : null}
                </span>
                <span className="mt-0.5 truncate text-xs text-muted-foreground">
                  {PERIOD[s.periodType]} · {s.content?.headline ?? (isBusy(s) ? "Writing…" : "—")}
                </span>
              </button>
            ))}
          </nav>
          {current ? <Entry key={current.id} s={current} /> : null}
        </div>
      )}
    </>
  );
}

function Entry({ s }: { s: Summary }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [headline, setHeadline] = useState(s.content?.headline ?? "");
  const [summary, setSummary] = useState(s.content?.summary ?? "");

  if (isBusy(s))
    return (
      <Surface className="grid min-h-72 place-items-center p-8 text-center">
        <div className="flex flex-col items-center gap-3">
          <Status value={s.status} label="Writing" />
          <p className="max-w-xs text-sm text-muted-foreground">Reading your activity for this period. This takes a few seconds.</p>
        </div>
      </Surface>
    );
  if (s.status === "FAILED" || !s.content)
    return (
      <Surface className="p-6">
        <Empty
          title="This summary couldn’t be written"
          description={s.errorCode ? `Reason: ${s.errorCode.toLowerCase().replace(/_/g, " ")}` : undefined}
          action={<RegenerateButton s={s} />}
        />
      </Surface>
    );

  async function save() {
    try {
      await api.patch(`/workspaces/${ws}/journal/${s.id}`, {
        content: { headline, summary, highlights: s.content!.highlights.map((h) => ({ text: h.text, pullRequestIds: h.pullRequestIds })) },
      });
      await qc.invalidateQueries({ queryKey: key("journal") });
      setEditing(false);
    } catch (e) {
      toast({ status: "error", title: "Couldn’t save", description: errorMessage(e) });
      throw e;
    }
  }

  return (
    <Surface className="p-6 md:p-8">
      <div className="flex items-start justify-between gap-4">
        <p className="eyebrow">
          {formatShort(s.periodStart)} – {formatShort(s.periodEnd)} · generated {relative(s.generatedAt)}
          {s.userEdited ? " · edited" : ""}
          {s.stale ? " · new activity since" : ""}
        </p>
        {!editing ? (
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
            </Button>
            <RegenerateButton s={s} icon />
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-4">
          <Input label="Headline" value={headline} onChange={setHeadline} reserveErrorLine />
          <TextArea label="Summary" value={summary} onChange={setSummary} rows={8} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <ActionButton onAction={save} loadingText="Saving" successText="Saved">
              Save
            </ActionButton>
          </div>
        </div>
      ) : (
        <article className="mt-3">
          <h2 className="text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] text-foreground">{s.content.headline}</h2>
          <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-foreground/90">{s.content.summary}</p>
          {s.content.highlights.length > 0 ? (
            <>
              <h3 className="eyebrow mt-8">Highlights</h3>
              <ul className="mt-2 flex list-disc flex-col gap-2 pl-5 marker:text-activity">
                {s.content.highlights.map((h, i) => (
                  <li key={i} className="text-foreground">
                    {h.text}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {s.content.themes && s.content.themes.length > 0 ? (
            <div className="mt-6 flex flex-wrap gap-1.5">
              {s.content.themes.map((t) => (
                <Tag key={t}>{t}</Tag>
              ))}
            </div>
          ) : null}
        </article>
      )}
    </Surface>
  );
}

function RegenerateButton({ s, icon }: { s: Summary; icon?: boolean }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast } = useToast();
  const run = async () => {
    try {
      await api.post(`/workspaces/${ws}/journal/${s.id}/regenerate`);
      await qc.invalidateQueries({ queryKey: key("journal") });
    } catch (e) {
      toast({ status: "error", title: "Couldn’t regenerate", description: errorMessage(e) });
    }
  };
  return icon ? (
    <Button variant="ghost" size="icon" aria-label="Regenerate" onClick={run}>
      <RotateCw className="size-4" />
    </Button>
  ) : (
    <Button variant="secondary" onClick={run}>
      Try again
    </Button>
  );
}
