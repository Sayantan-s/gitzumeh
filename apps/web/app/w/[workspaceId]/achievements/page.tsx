"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Award, Check, GitMerge, Pencil, X } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/app/providers";
import { Empty, ErrorState, Loading, PageHeader, Surface, Tag, TextArea } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { StatefulButton, type ButtonState } from "@/components/motion/button/stateful";
import { CenterMorphModal, CenterMorphModalContent } from "@/components/motion/center-morph-modal";
import { CopyButton } from "@/components/motion/copy-button";
import { Input } from "@/components/motion/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { api, errorMessage } from "@/lib/api";
import { CATEGORY_LABEL, formatShort } from "@/lib/format";
import type { Achievement, AchievementStatus } from "@/lib/types";
import { useWorkspaceId, useWsKey } from "@/lib/workspace";

const EXIT = { duration: 0.18, ease: [0.23, 1, 0.32, 1] } as const;

export default function AchievementsPage() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast } = useToast();
  const reduce = useReducedMotion();
  const [status, setStatus] = useState<AchievementStatus>("SUGGESTED");
  const [editing, setEditing] = useState<Achievement | null>(null);

  const list = useQuery({
    queryKey: key("achievements", status),
    queryFn: () => api.get<Achievement[]>(`/workspaces/${ws}/achievements`, { status, limit: 100 }),
  });

  const decide = useMutation({
    mutationFn: ({ a, action }: { a: Achievement; action: "approve" | "reject" }) =>
      api.post(`/workspaces/${ws}/achievements/${a.id}/${action}`),
    // The card leaves at once; its siblings close the gap while it fades.
    onMutate: ({ a }) => {
      qc.setQueryData<Achievement[]>(key("achievements", status), (d) => d?.filter((x) => x.id !== a.id));
    },
    onSuccess: (_d, { action, a }) =>
      toast({ status: "success", title: action === "approve" ? "Approved" : "Rejected", description: a.title }),
    onError: (e) => toast({ status: "error", title: "Couldn’t update achievement", description: errorMessage(e) }),
    onSettled: () => qc.invalidateQueries({ queryKey: key("achievements") }),
  });

  return (
    <>
      <PageHeader
        title="Achievements"
        description="DevTrack groups merged work into achievements. They’re proposals until you approve them; only approved ones reach your resume."
      />

      <Tabs variant="segment" value={status} onValueChange={(v) => setStatus(v as AchievementStatus)} className="mb-6">
        <TabsList>
          <TabsTrigger value="SUGGESTED">To review</TabsTrigger>
          <TabsTrigger value="APPROVED">Approved</TabsTrigger>
          <TabsTrigger value="REJECTED">Rejected</TabsTrigger>
        </TabsList>
      </Tabs>

      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty
          icon={<Award />}
          title={status === "SUGGESTED" ? "Nothing to review" : status === "APPROVED" ? "No approved achievements yet" : "Nothing rejected"}
          description={status === "SUGGESTED" ? "New suggestions appear after merged pull requests are analyzed." : undefined}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          <AnimatePresence mode="popLayout" initial={false}>
            {list.data.map((a) => (
              <motion.li
                key={a.id}
                layout={!reduce}
                exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.98, transition: EXIT }}
                transition={{ type: "spring", duration: 0.35, bounce: 0 }}
              >
                <AchievementCard
                  a={a}
                  onEdit={() => setEditing(a)}
                  onApprove={a.status === "SUGGESTED" ? () => decide.mutate({ a, action: "approve" }) : undefined}
                  onReject={a.status === "SUGGESTED" ? () => decide.mutate({ a, action: "reject" }) : undefined}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <EditAchievement achievement={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function AchievementCard({
  a,
  onEdit,
  onApprove,
  onReject,
}: {
  a: Achievement;
  onEdit: () => void;
  onApprove?: () => void;
  onReject?: () => void;
}) {
  return (
    <Surface className="p-5">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold tracking-[-0.01em] text-foreground">{a.title}</h2>
            {a.category ? <Tag>{CATEGORY_LABEL[a.category]}</Tag> : null}
            {a.userEdited ? <Tag>Edited</Tag> : null}
          </div>
          <p className="mt-1.5 text-muted-foreground">{a.description}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label="Edit" onClick={onEdit}>
          <Pencil className="size-4" />
        </Button>
      </div>

      {a.resumeBullet ? (
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-muted/70 px-4 py-3">
          <p className="min-w-0 flex-1 text-[15px] text-foreground">{a.resumeBullet}</p>
          <CopyButton value={a.resumeBullet} />
        </div>
      ) : null}

      {a.evidence.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-1">
          {a.evidence.map((e) => (
            <li key={e.pullRequestId}>
              <a href={e.htmlUrl} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                <GitMerge className="size-3.5 shrink-0 text-activity" />
                <span className="truncate">{e.title}</span>
                <span className="shrink-0 tabular">
                  {e.repository}#{e.number}
                  {e.mergedAt ? ` · ${formatShort(e.mergedAt)}` : ""}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {a.technologies.length > 0 || onApprove ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap gap-1.5">
            {a.technologies.slice(0, 8).map((t) => (
              <Tag key={t}>{t}</Tag>
            ))}
          </div>
          {onApprove && onReject ? (
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={onReject}>
                <X className="size-4" />
                Reject
              </Button>
              <Button variant="primary" size="sm" onClick={onApprove}>
                <Check className="size-4" />
                Approve
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Surface>
  );
}

function EditAchievement({ achievement, onClose }: { achievement: Achievement | null; onClose: () => void }) {
  return (
    <CenterMorphModal open={Boolean(achievement)} onOpenChange={(o) => !o && onClose()}>
      <CenterMorphModalContent ariaLabel="Edit achievement" className="max-w-lg">
        {achievement ? <EditForm a={achievement} onDone={onClose} /> : null}
      </CenterMorphModalContent>
    </CenterMorphModal>
  );
}

function EditForm({ a, onDone }: { a: Achievement; onDone: () => void }) {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const [title, setTitle] = useState(a.title);
  const [description, setDescription] = useState(a.description);
  const [bullet, setBullet] = useState(a.resumeBullet ?? "");
  const [state, setState] = useState<ButtonState>("idle");
  const [error, setError] = useState<string>();

  async function save() {
    setState("loading");
    try {
      await api.patch(`/workspaces/${ws}/achievements/${a.id}`, {
        title: title.trim(),
        description: description.trim(),
        resumeBullet: bullet.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: key("achievements") });
      setState("success");
      setTimeout(onDone, 500);
    } catch (e) {
      setError(errorMessage(e));
      setState("error");
      setTimeout(() => setState("idle"), 1200);
    }
  }

  return (
    <form
      className="flex flex-col gap-1 p-7"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2 className="title mb-4 pr-8 text-foreground">Edit achievement</h2>
      <Input label="Title" value={title} onChange={setTitle} reserveErrorLine />
      <TextArea label="Description" value={description} onChange={setDescription} rows={4} />
      <TextArea label="Resume bullet" value={bullet} onChange={setBullet} rows={2} hint="One line, in your words. Keep claims to what the evidence shows." />
      {error ? <p className="px-1 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <StatefulButton type="submit" state={state} loadingText="Saving" successText="Saved" disabled={!title.trim() || !description.trim()}>
          Save
        </StatefulButton>
      </div>
    </form>
  );
}
