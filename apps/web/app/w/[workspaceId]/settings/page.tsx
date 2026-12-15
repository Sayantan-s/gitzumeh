"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { CompaniesPanel } from "@/components/settings/companies";
import { GitHubPanel } from "@/components/settings/github";
import { PrivacyPanel } from "@/components/settings/privacy";
import { ProfilePanel } from "@/components/settings/profile";
import { UsagePanel } from "@/components/settings/usage";
import { WorkspacePanel } from "@/components/settings/workspace";
import { Loading, PageHeader } from "@/components/app/ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/motion/tabs";

const TABS = [
  { id: "profile", label: "Profile" },
  { id: "github", label: "GitHub" },
  { id: "companies", label: "Companies" },
  { id: "workspace", label: "Workspace" },
  { id: "privacy", label: "Privacy & AI" },
  { id: "usage", label: "Usage" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function Settings() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: TabId = TABS.some((t) => t.id === raw) ? (raw as TabId) : "profile";

  return (
    <>
      <PageHeader title="Settings" />
      <Tabs
        variant="underline"
        value={tab}
        onValueChange={(v) => router.replace(`${pathname}?tab=${v}`, { scroll: false })}
      >
        <TabsList className="mb-8">
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {/* Panels switch instantly: tabs are flipped many times in a sitting. */}
        <TabsContent value="profile">
          <ProfilePanel />
        </TabsContent>
        <TabsContent value="github">
          <GitHubPanel />
        </TabsContent>
        <TabsContent value="companies">
          <CompaniesPanel />
        </TabsContent>
        <TabsContent value="workspace">
          <WorkspacePanel />
        </TabsContent>
        <TabsContent value="privacy">
          <PrivacyPanel />
        </TabsContent>
        <TabsContent value="usage">
          <UsagePanel />
        </TabsContent>
      </Tabs>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Settings />
    </Suspense>
  );
}
