"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, Empty, ErrorState, Loading, Section, Surface, Tag } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { CenterMorphModal, CenterMorphModalContent } from "@/components/motion/center-morph-modal";
import { Checkbox } from "@/components/motion/checkbox";
import { Input } from "@/components/motion/input";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Company } from "@/lib/types";
import { useWorkspaceId, useWsKey } from "@/lib/workspace";

export function CompaniesPanel() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Company | null>(null);
  const list = useQuery({ queryKey: key("companies"), queryFn: () => api.get<Company[]>(`/workspaces/${ws}/companies`) });

  if (list.isError) return <ErrorState error={list.error} onRetry={() => list.refetch()} />;
  if (!list.data) return <Loading />;

  return (
    <div className="max-w-3xl">
      <Section
        title="Employment"
        description="Companies group your work on the resume and in journal periods."
        action={
          list.data.length > 0 ? (
            <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
              <Plus className="size-4" />
              Add company
            </Button>
          ) : undefined
        }
      >
        <Surface>
          {list.data.length === 0 ? (
            <Empty
              icon={<Briefcase />}
              title="No companies yet"
              description="Add where you’ve worked so achievements land under the right heading."
              action={<Button onClick={() => setAdding(true)}>Add company</Button>}
            />
          ) : (
            list.data.map((c) => (
              <div key={c.id} className="group flex items-center gap-4 border-b border-border px-5 py-4 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">{c.name}</span>
                    {c.isCurrent ? <Tag>Current</Tag> : null}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {c.startDate ? formatDate(c.startDate) : "Start not set"} – {c.isCurrent ? "present" : c.endDate ? formatDate(c.endDate) : "—"}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove ${c.name}`} onClick={() => setRemoving(c)}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))
          )}
        </Surface>
      </Section>

      <CenterMorphModal open={adding} onOpenChange={setAdding}>
        <CenterMorphModalContent ariaLabel="Add company" className="max-w-md">
          {adding ? <AddCompany onDone={() => setAdding(false)} /> : null}
        </CenterMorphModalContent>
      </CenterMorphModal>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? "company"}?`}
        description="Achievements and resume bullets stay, but lose this company heading."
        confirmLabel="Remove"
        onConfirm={async () => {
          await api.del(`/workspaces/${ws}/companies/${removing!.id}`);
          await qc.invalidateQueries({ queryKey: key("companies") });
        }}
      />
    </div>
  );
}

function AddCompany({ onDone }: { onDone: () => void }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [current, setCurrent] = useState(true);
  const [state, setState] = useState<ButtonState>("idle");
  const [error, setError] = useState<string>();
  const rangeError = start && end && !current && start > end ? "Ends before it starts." : undefined;

  async function submit() {
    if (!name.trim() || rangeError) return;
    setState("loading");
    try {
      await api.post(`/workspaces/${ws}/companies`, {
        name: name.trim(),
        startDate: start || null,
        endDate: current ? null : end || null,
        isCurrent: current,
      });
      await qc.invalidateQueries({ queryKey: key("companies") });
      setState("success");
      setTimeout(onDone, 400);
    } catch (e) {
      setError(errorMessage(e));
      setState("error");
      setTimeout(() => setState("idle"), 1200);
    }
  }

  return (
    <form
      className="p-7"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="title pr-8 text-foreground">Add company</h2>
      <div className="mt-6 flex flex-col gap-1">
        <Input label="Company" value={name} onChange={setName} autoFocus reserveErrorLine />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Started" type="date" value={start} onChange={setStart} reserveErrorLine />
          <Input label="Ended" type="date" value={current ? "" : end} onChange={setEnd} disabled={current} error={rangeError} reserveErrorLine />
        </div>
        <Checkbox checked={current} onCheckedChange={setCurrent} label="I work here now" />
      </div>
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-7 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <StatefulButton type="submit" state={state} loadingText="Adding" successText="Added" disabled={!name.trim() || Boolean(rangeError)}>
          Add
        </StatefulButton>
      </div>
    </form>
  );
}
