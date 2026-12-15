"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, Avatar, ConfirmDialog, ErrorState, Loading, Section, Surface, Tag } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { CopyButton } from "@/components/motion/copy-button";
import { Input } from "@/components/motion/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/motion/select";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth-client";
import type { Invitation, Member, Role } from "@/lib/types";
import { useWorkspaceId, useWorkspaces, useWsKey } from "@/lib/workspace";

const ROLE_LABEL: Record<Role, string> = { OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member" };

export function WorkspacePanel() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const router = useRouter();
  const { toast } = useToast();
  const session = useSession();
  const workspace = useWorkspaces().data?.find((w) => w.id === ws);
  const members = useQuery({ queryKey: key("members"), queryFn: () => api.get<Member[]>(`/workspaces/${ws}/members`) });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [danger, setDanger] = useState<"leave" | "delete" | null>(null);

  useEffect(() => {
    if (workspace) setName(workspace.name);
  }, [workspace]);

  if (members.isError) return <ErrorState error={members.error} onRetry={() => members.refetch()} />;
  if (!workspace || !members.data) return <Loading />;
  const canManage = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const isOwner = workspace.role === "OWNER";

  return (
    <div className="max-w-3xl">
      <Section title="Workspace">
        <div className="flex max-w-xl items-start gap-3">
          <Input label="Name" value={name} onChange={setName} disabled={!canManage} className="flex-1" reserveErrorLine />
          {canManage ? (
            <ActionButton
              className="mt-[1.6rem]"
              variant="secondary"
              disabled={!name.trim() || name === workspace.name}
              loadingText="Saving"
              successText="Saved"
              onAction={async () => {
                await api.patch(`/workspaces/${ws}`, { name: name.trim() });
                await qc.invalidateQueries({ queryKey: ["workspaces"] });
              }}
            >
              Rename
            </ActionButton>
          ) : null}
        </div>
      </Section>

      <Section title="Members" description={`${members.data.length} ${members.data.length === 1 ? "person" : "people"}`}>
        <Surface>
          {members.data.map((m) => {
            const self = m.userId === session.data?.user.id;
            return (
              <div key={m.id} className="flex items-center gap-4 border-b border-border px-5 py-3.5 last:border-b-0">
                <Avatar name={m.name} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">
                    {m.name} {self ? <span className="text-muted-foreground">(you)</span> : null}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{m.email}</p>
                </div>
                {canManage && !self ? (
                  <>
                    <Select
                      value={m.role}
                      onValueChange={async (v) => {
                        try {
                          await api.patch(`/workspaces/${ws}/members/${m.id}`, { role: v });
                          await qc.invalidateQueries({ queryKey: key("members") });
                        } catch (e) {
                          toast({ status: "error", title: "Couldn’t change role", description: errorMessage(e) });
                        }
                      }}
                      className="w-32"
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(isOwner ? (["OWNER", "ADMIN", "MEMBER"] as const) : (["ADMIN", "MEMBER"] as const)).map((r) => (
                          <SelectItem key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <Tag>{ROLE_LABEL[m.role]}</Tag>
                )}
              </div>
            );
          })}
        </Surface>

        {canManage ? (
          <div className="mt-6">
            <p className="mb-3 font-medium text-foreground">Invite someone</p>
            <div className="flex flex-wrap items-start gap-3">
              <Input aria-label="Email" type="email" placeholder="teammate@company.com" value={email} onChange={setEmail} className="min-w-56 flex-1" />
              <Select value={role} onValueChange={(v) => setRole(v as typeof role)} className="w-32">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MEMBER">Member</SelectItem>
                  <SelectItem value="ADMIN">Admin</SelectItem>
                </SelectContent>
              </Select>
              <ActionButton
                disabled={!/^\S+@\S+\.\S+$/.test(email)}
                loadingText="Inviting"
                successText="Invited"
                onAction={async () => {
                  try {
                    const inv = await api.post<Invitation>(`/workspaces/${ws}/members/invitations`, { email, role });
                    setInvite(inv);
                    setEmail("");
                  } catch (e) {
                    toast({ status: "error", title: "Couldn’t invite", description: errorMessage(e) });
                    throw e;
                  }
                }}
              >
                Invite
              </ActionButton>
            </div>
            {invite ? (
              <div className="mt-4 flex items-center gap-3 rounded-xl bg-muted/70 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-foreground">Share this link with {invite.email}. It works once and only for that address.</p>
                  <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{invite.acceptUrl}</p>
                </div>
                <CopyButton value={invite.acceptUrl} showLabel />
              </div>
            ) : null}
          </div>
        ) : null}
      </Section>

      <Section title="Danger zone">
        <Surface className="divide-y divide-border">
          {!isOwner ? (
            <div className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-medium text-foreground">Leave workspace</p>
                <p className="text-sm text-muted-foreground">You’ll lose access until someone invites you again.</p>
              </div>
              <Button variant="outline" onClick={() => setDanger("leave")}>
                Leave
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-medium text-foreground">Delete workspace</p>
                <p className="text-sm text-muted-foreground">Removes every connection, pull request, analysis and document in it.</p>
              </div>
              <Button variant="outline" className="text-destructive" onClick={() => setDanger("delete")}>
                Delete
              </Button>
            </div>
          )}
        </Surface>
      </Section>

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.name ?? "member"}?`}
        description="They lose access to this workspace right away."
        confirmLabel="Remove"
        onConfirm={async () => {
          await api.del(`/workspaces/${ws}/members/${removing!.id}`);
          await qc.invalidateQueries({ queryKey: key("members") });
        }}
      />
      <ConfirmDialog
        open={danger !== null}
        onOpenChange={(o) => !o && setDanger(null)}
        title={danger === "delete" ? `Delete ${workspace.name}?` : `Leave ${workspace.name}?`}
        description={danger === "delete" ? "This can’t be undone." : "You can rejoin only with a new invitation."}
        confirmLabel={danger === "delete" ? "Delete workspace" : "Leave"}
        onConfirm={async () => {
          if (danger === "delete") await api.del(`/workspaces/${ws}`);
          else await api.post(`/workspaces/${ws}/leave`);
          await qc.invalidateQueries({ queryKey: ["workspaces"] });
          router.replace("/");
        }}
      />
    </div>
  );
}
