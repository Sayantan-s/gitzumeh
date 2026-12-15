"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, ConfirmDialog, Empty, ErrorState, Loading, PageHeader, Status, Surface } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { CenterMorphModal, CenterMorphModalContent } from "@/components/motion/center-morph-modal";
import { CopyButton } from "@/components/motion/copy-button";
import { Input } from "@/components/motion/input";
import { api, ApiError, errorMessage } from "@/lib/api";
import { relative } from "@/lib/format";
import type { Resume } from "@/lib/types";
import { useWorkspaceId, useWsKey, useWsPath } from "@/lib/workspace";
import { cn } from "@/lib/utils";

export default function ResumePage() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const list = useQuery({
    queryKey: key("resumes"),
    queryFn: () => api.get<Resume[]>(`/workspaces/${ws}/resumes`, { limit: 50 }),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "GENERATING") ? 3000 : false),
  });
  const current = list.data?.find((r) => r.id === selected) ?? list.data?.[0] ?? null;

  return (
    <>
      <PageHeader
        title="Resume"
        description="Bullets drafted from your approved achievements. Each keeps its evidence; nothing is claimed that your pull requests don’t show."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New resume
          </Button>
        }
      />

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty
          icon={<FileText />}
          title="No resumes yet"
          description="Approve a few achievements first, then draft a resume aimed at the role you want."
          action={<Button onClick={() => setCreating(true)}>New resume</Button>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
          <nav aria-label="Resumes" className="-mx-2 flex flex-col gap-0.5">
            {list.data.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelected(r.id)}
                aria-current={current?.id === r.id ? "true" : undefined}
                className={cn("flex flex-col rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/70", current?.id === r.id && "bg-muted")}
              >
                <span className="truncate text-sm font-medium text-foreground">{r.title}</span>
                <span className="mt-0.5 truncate text-xs text-muted-foreground">{r.targetRole ?? `Updated ${relative(r.updatedAt)}`}</span>
              </button>
            ))}
          </nav>
          {current ? <ResumeView key={current.id} r={current} onDeleted={() => setSelected(null)} /> : null}
        </div>
      )}

      <CenterMorphModal open={creating} onOpenChange={setCreating}>
        <CenterMorphModalContent ariaLabel="New resume" className="max-w-md">
          {creating ? (
            <NewResume
              onDone={(id) => {
                setCreating(false);
                if (id) setSelected(id);
              }}
            />
          ) : null}
        </CenterMorphModalContent>
      </CenterMorphModal>
    </>
  );
}

function NewResume({ onDone }: { onDone: (id?: string) => void }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const path = useWsPath();
  const qc = useQueryClient();
  const [title, setTitle] = useState("My resume");
  const [role, setRole] = useState("");
  const [state, setState] = useState<ButtonState>("idle");
  const [error, setError] = useState<{ message: string; consent: boolean } | null>(null);

  async function submit() {
    setState("loading");
    setError(null);
    try {
      const r = await api.post<{ resumeId: string }>(`/workspaces/${ws}/resumes/generate`, {
        title: title.trim() || undefined,
        targetRole: role.trim() || undefined,
        format: "MARKDOWN",
      });
      await qc.invalidateQueries({ queryKey: key("resumes") });
      setState("success");
      setTimeout(() => onDone(r.resumeId), 400);
    } catch (e) {
      setError({ message: errorMessage(e), consent: e instanceof ApiError && e.code === "CONSENT_REQUIRED" });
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
      <h2 className="title pr-8 text-foreground">New resume</h2>
      <p className="mt-1 text-sm text-muted-foreground">Drafted from every approved achievement. You can edit each bullet afterwards.</p>
      <div className="mt-6 flex flex-col gap-1">
        <Input label="Title" value={title} onChange={setTitle} reserveErrorLine />
        <Input label="Target role" placeholder="Senior Frontend Engineer" value={role} onChange={setRole} reserveErrorLine />
      </div>
      {error ? (
        <p className="text-sm text-destructive">
          {error.message}{" "}
          {error.consent ? (
            <a href={path("/settings?tab=privacy")} className="font-medium underline underline-offset-4">
              Review consent
            </a>
          ) : null}
        </p>
      ) : null}
      <div className="mt-6 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
        <StatefulButton type="submit" state={state} loadingText="Drafting" successText="Queued">
          Draft resume
        </StatefulButton>
      </div>
    </form>
  );
}

function ResumeView({ r, onDeleted }: { r: Resume; onDeleted: () => void }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const base = `/workspaces/${ws}/resumes/${r.id}`;

  async function exportMd() {
    const out = await api.post<{ filename: string; content: string }>(`${base}/export`, { format: "MARKDOWN" });
    const url = URL.createObjectURL(new Blob([out.content], { type: "text/markdown" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: out.filename });
    a.click();
    URL.revokeObjectURL(url);
  }

  async function patchBullet(id: string, change: { text?: string; remove?: boolean }) {
    try {
      await api.patch(base, { bullets: [{ id, ...change }] });
      await qc.invalidateQueries({ queryKey: key("resumes") });
    } catch (e) {
      toast({ status: "error", title: "Couldn’t save", description: errorMessage(e) });
    }
  }

  if (r.status === "GENERATING" || r.status === "DRAFT")
    return (
      <Surface className="grid min-h-72 place-items-center p-8 text-center">
        <div className="flex flex-col items-center gap-3">
          <Status value="GENERATING" label="Drafting" />
          <p className="max-w-xs text-sm text-muted-foreground">Writing bullets from your approved achievements.</p>
        </div>
      </Surface>
    );

  const markdown = r.bullets.map((b) => `- ${b.text}`).join("\n");

  return (
    <Surface className="p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="title text-foreground">{r.title}</h2>
          {r.targetRole ? <p className="mt-1 text-sm text-muted-foreground">For {r.targetRole}</p> : null}
        </div>
        <div className="flex items-center gap-1">
          {r.status === "READY" ? (
            <>
              <CopyButton value={markdown} />
              <ActionButton variant="secondary" size="sm" onAction={exportMd} loadingText="Exporting" successText="Downloaded" icon={<Download className="size-4" />}>
                Markdown
              </ActionButton>
            </>
          ) : null}
          <Button variant="ghost" size="icon" aria-label="Delete resume" onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {r.status === "FAILED" ? (
        <Empty title="This draft failed" description={r.errorCode ? `Reason: ${r.errorCode.toLowerCase().replace(/_/g, " ")}` : undefined} />
      ) : r.bullets.length === 0 ? (
        <Empty title="No bullets" description="There were no approved achievements to draft from." />
      ) : (
        <ul className="mt-6 flex flex-col">
          {r.bullets.map((b) => (
            <Bullet key={b.id} text={b.text} edited={b.userEdited} onSave={(text) => patchBullet(b.id, { text })} onRemove={() => patchBullet(b.id, { remove: true })} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this resume?"
        description="Its bullets and edits are removed. Your achievements stay as they are."
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.del(base);
          await qc.invalidateQueries({ queryKey: key("resumes") });
          onDeleted();
        }}
      />
    </Surface>
  );
}

/** Click to edit in place; Enter saves, Escape cancels. */
function Bullet({ text, edited, onSave, onRemove }: { text: string; edited: boolean; onSave: (t: string) => Promise<void>; onRemove: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <li className="group flex items-start gap-3 border-b border-border py-3 last:border-b-0">
      <span aria-hidden className="mt-[0.6rem] size-1.5 shrink-0 rounded-full bg-activity" />
      {draft === null ? (
        <button type="button" onClick={() => setDraft(text)} className="min-w-0 flex-1 text-left text-[15px] text-foreground" title="Edit">
          {text}
          {edited ? <span className="ml-2 text-xs text-muted-foreground">edited</span> : null}
        </button>
      ) : (
        <textarea
          autoFocus
          value={draft}
          rows={2}
          maxLength={400}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim() && draft !== text) void onSave(draft.trim());
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.blur();
            }
            if (e.key === "Escape") setDraft(null);
          }}
          className="min-w-0 flex-1 resize-none rounded-lg bg-muted/70 px-2 py-1 text-[15px] text-foreground outline-none ring-ring/20 focus:ring-4"
        />
      )}
      <button
        type="button"
        aria-label="Remove bullet"
        onClick={onRemove}
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0"
      >
        <X className="size-3.5" />
      </button>
    </li>
  );
}
