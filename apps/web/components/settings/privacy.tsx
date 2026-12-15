"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/components/app/providers";
import { ActionButton, ConfirmDialog, ErrorState, Loading, Section, Surface } from "@/components/app/ui";
import { Button } from "@/components/motion/button/base";
import { Switch } from "@/components/motion/switch";
import { api, errorMessage } from "@/lib/api";
import type { Consent, ConsentPolicy, ConsentScope, PrivacySettings } from "@/lib/types";
import { useWorkspaceId, useWorkspaces, useWsKey } from "@/lib/workspace";

const SCOPES: { scope: ConsentScope; label: string }[] = [
  { scope: "PR_DIFF_ANALYSIS", label: "Analyze code changes" },
  { scope: "PR_METADATA_ANALYSIS", label: "Analyze pull request metadata" },
  { scope: "JOURNAL_GENERATION", label: "Write journal summaries" },
  { scope: "RESUME_GENERATION", label: "Draft resume bullets" },
];

const SETTINGS: { field: keyof PrivacySettings; label: string; description: string }[] = [
  { field: "metadataOnlyMode", label: "Metadata only", description: "Never send code excerpts, even with consent. Analyses use titles, descriptions and file names." },
  { field: "includeReviewComments", label: "Include review comments", description: "Let analyses read review discussion on pull requests." },
  { field: "retainAnalysisOnRevoke", label: "Keep analyses after revoking consent", description: "Off deletes analyses made under a consent when it’s revoked." },
];

export function PrivacyPanel() {
  const ws = useWorkspaceId();
  const key = useWsKey();
  const qc = useQueryClient();
  const { toast, update } = useToast();
  const role = useWorkspaces().data?.find((w) => w.id === ws)?.role;
  const canManage = role === "OWNER" || role === "ADMIN";
  const [deleting, setDeleting] = useState<"ANALYSES" | "WORKSPACE_DATA" | null>(null);

  const policy = useQuery({ queryKey: ["consent-policy", ws], queryFn: () => api.get<ConsentPolicy>(`/workspaces/${ws}/consents/policy`), staleTime: Infinity });
  const consents = useQuery({ queryKey: key("consents"), queryFn: () => api.get<{ policyVersion: string; consents: Consent[] }>(`/workspaces/${ws}/consents`) });
  const settings = useQuery({ queryKey: key("privacy-settings"), queryFn: () => api.get<PrivacySettings>(`/workspaces/${ws}/privacy/settings`) });

  const toggleConsent = useMutation({
    mutationFn: async ({ scope, on }: { scope: ConsentScope; on: boolean }) => {
      if (on) return api.post(`/workspaces/${ws}/consents`, { scope, policyVersion: policy.data!.version });
      const c = consents.data?.consents.find((x) => x.scope === scope && x.status === "GRANTED");
      if (c) return api.post(`/workspaces/${ws}/consents/${c.id}/revoke`);
    },
    onError: (e) => toast({ status: "error", title: "Couldn’t update consent", description: errorMessage(e) }),
    onSettled: () => qc.invalidateQueries({ queryKey: key("consents") }),
  });

  const updateSettings = useMutation({
    mutationFn: (patch: Partial<PrivacySettings>) => api.patch<PrivacySettings>(`/workspaces/${ws}/privacy/settings`, patch),
    onMutate: (patch) => {
      const prev = qc.getQueryData<PrivacySettings>(key("privacy-settings"));
      qc.setQueryData<PrivacySettings>(key("privacy-settings"), (s) => s && { ...s, ...patch });
      return { prev };
    },
    onError: (e, _p, ctx) => {
      qc.setQueryData(key("privacy-settings"), ctx?.prev);
      toast({ status: "error", title: "Couldn’t save setting", description: errorMessage(e) });
    },
  });

  async function exportData() {
    const req = await api.post<{ id: string }>(`/workspaces/${ws}/privacy/data-export`);
    const id = toast({ status: "loading", title: "Preparing your export", description: "This page will download it when it’s ready.", duration: 0 });
    // The worker builds the export; check back until it settles.
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const r = await api.get<{ status: string; result?: unknown }>(`/workspaces/${ws}/privacy/data-exports/${req.id}`);
      if (r.status === "COMPLETED") {
        const url = URL.createObjectURL(new Blob([JSON.stringify(r.result, null, 2)], { type: "application/json" }));
        Object.assign(document.createElement("a"), { href: url, download: `devtrack-export-${new Date().toISOString().slice(0, 10)}.json` }).click();
        URL.revokeObjectURL(url);
        update(id, { status: "success", title: "Export downloaded", description: undefined, duration: 3000 });
        return;
      }
      if (r.status === "FAILED") break;
    }
    update(id, { status: "error", title: "Export didn’t finish", description: "Try again in a minute.", duration: 5000 });
  }

  if (policy.isError) return <ErrorState error={policy.error} onRetry={() => policy.refetch()} />;
  if (!policy.data || !consents.data) return <Loading />;
  const granted = (scope: ConsentScope) => consents.data.consents.some((c) => c.scope === scope && c.current);
  const outdated = consents.data.consents.some((c) => c.status === "GRANTED" && !c.current);

  return (
    <div className="max-w-3xl">
      <Section title="AI processing" description={`Policy ${policy.data.version} · ${policy.data.provider}`}>
        <p className="mb-5 max-w-2xl text-[15px] text-foreground/90">{policy.data.summary}</p>
        {outdated ? (
          <p className="mb-4 rounded-xl bg-warning/15 px-4 py-3 text-sm text-foreground">
            The policy changed since you last agreed. Turn on what you still want under the new version.
          </p>
        ) : null}
        <Surface>
          {SCOPES.map(({ scope, label }) => (
            <div key={scope} className="flex items-center gap-6 border-b border-border px-5 py-4 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{label}</p>
                <p className="text-sm text-muted-foreground">{policy.data.scopes[scope]}</p>
              </div>
              <Switch
                checked={toggleConsent.isPending && toggleConsent.variables?.scope === scope ? toggleConsent.variables.on : granted(scope)}
                onCheckedChange={(on) => toggleConsent.mutate({ scope, on })}
                ariaLabel={label}
              />
            </div>
          ))}
        </Surface>
        <p className="mt-3 text-sm text-muted-foreground">{policy.data.retention} {policy.data.revocation}</p>
      </Section>

      <Section title="Workspace controls" description={canManage ? "Apply to everyone in this workspace." : "Only owners and admins can change these."}>
        {!settings.data ? (
          <Loading />
        ) : (
          <Surface>
            {SETTINGS.map(({ field, label, description }) => (
              <div key={field} className="flex items-center gap-6 border-b border-border px-5 py-4 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-foreground">{label}</p>
                  <p className="text-sm text-muted-foreground">{description}</p>
                </div>
                <Switch
                  checked={settings.data![field]}
                  disabled={!canManage}
                  onCheckedChange={(v) => updateSettings.mutate({ [field]: v })}
                  ariaLabel={label}
                />
              </div>
            ))}
          </Surface>
        )}
      </Section>

      <Section title="Your data">
        <Surface className="divide-y divide-border">
          <div className="flex items-center justify-between gap-4 p-5">
            <div>
              <p className="font-medium text-foreground">Export</p>
              <p className="text-sm text-muted-foreground">Everything DevTrack holds about you here, as JSON.</p>
            </div>
            <ActionButton variant="secondary" onAction={exportData} loadingText="Preparing" successText="Downloaded">
              Export
            </ActionButton>
          </div>
          <div className="flex items-center justify-between gap-4 p-5">
            <div>
              <p className="font-medium text-foreground">Delete analyses</p>
              <p className="text-sm text-muted-foreground">Removes every AI analysis. Pull requests and activity stay.</p>
            </div>
            <Button variant="outline" onClick={() => setDeleting("ANALYSES")}>
              Delete
            </Button>
          </div>
          {canManage ? (
            <div className="flex items-center justify-between gap-4 p-5">
              <div>
                <p className="font-medium text-foreground">Delete workspace data</p>
                <p className="text-sm text-muted-foreground">Removes imported GitHub data, analyses and documents. The workspace stays.</p>
              </div>
              <Button variant="outline" className="text-destructive" onClick={() => setDeleting("WORKSPACE_DATA")}>
                Delete
              </Button>
            </div>
          ) : null}
        </Surface>
      </Section>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting === "ANALYSES" ? "Delete all analyses?" : "Delete all workspace data?"}
        description="The deletion runs in the background and can’t be undone."
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.post(`/workspaces/${ws}/privacy/deletion-requests`, { scope: deleting });
          toast({ status: "success", title: "Deletion requested", description: "It completes in the background." });
        }}
      />
    </div>
  );
}
