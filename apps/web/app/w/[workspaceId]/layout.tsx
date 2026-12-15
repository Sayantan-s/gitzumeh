"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Award,
  BookOpen,
  Check,
  ChevronsUpDown,
  FileText,
  FolderGit2,
  GitPullRequest,
  LayoutGrid,
  LogOut,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Avatar, Loading } from "@/components/app/ui";
import { Mark } from "@/components/app/wordmark";
import {
  AnimatedSidebar,
  AnimatedSidebarClose,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarProvider,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
} from "@/components/motion/animated-sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/motion/dropdown-menu";
import { signOut, useSession } from "@/lib/auth-client";
import { rememberWorkspace, useMe, useWorkspaces } from "@/lib/workspace";

const NAV = [
  { href: "", label: "Overview", icon: LayoutGrid },
  { href: "/pull-requests", label: "Pull requests", icon: GitPullRequest },
  { href: "/achievements", label: "Achievements", icon: Award },
  { href: "/journal", label: "Journal", icon: BookOpen },
  { href: "/resume", label: "Resume", icon: FileText },
  { href: "/repositories", label: "Repositories", icon: FolderGit2 },
] as const;

export default function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  return <Shell params={params}>{children}</Shell>;
}

function Shell({ children, params }: { children: ReactNode; params: Promise<{ workspaceId: string }> }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();
  const signedIn = Boolean(session.data);
  const workspaces = useWorkspaces(signedIn);
  const me = useMe(signedIn);
  const workspaceId = pathname.split("/")[2] ?? "";
  void params;

  const current = workspaces.data?.find((w) => w.id === workspaceId);

  useEffect(() => {
    if (!session.isPending && !session.data) router.replace("/sign-in");
  }, [session.isPending, session.data, router]);

  useEffect(() => {
    if (workspaces.data && !current) router.replace("/");
    if (current) rememberWorkspace(current.id);
  }, [workspaces.data, current, router]);

  if (!session.data || !current) return <Loading className="min-h-dvh" />;

  const base = `/w/${workspaceId}`;
  const isActive = (href: string) =>
    href === "" ? pathname === base : pathname.startsWith(`${base}${href}`);
  const user = me.data;

  // Sidebar rows are real links (middle-click, copy link); plain clicks route client-side.
  const clientNav = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest("a");
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
    const url = new URL(a.href);
    if (url.origin !== window.location.origin) return;
    e.preventDefault();
    router.push(url.pathname + url.search);
  };
  const displayName = user?.displayName || session.data.user.name;

  return (
    <AnimatedSidebarProvider className="min-h-dvh bg-background" style={{ "--sidebar-width": "15rem" } as never}>
      <AnimatedSidebar ariaLabel="DevTrack" collapsible="icon" panelClassName="border-border">
        <div className="contents" onClickCapture={clientNav}>
        <AnimatedSidebarHeader className="p-3 pb-2">
          <div className="flex min-h-11 items-center gap-2 overflow-hidden px-1">
            <WorkspaceSwitcher currentId={workspaceId} currentName={current.name} />
            <AnimatedSidebarClose className="ml-auto text-muted-foreground hover:bg-muted md:hidden">
              <X aria-hidden className="size-4" />
            </AnimatedSidebarClose>
          </div>
        </AnimatedSidebarHeader>

        <AnimatedSidebarContent className="px-2 pt-1">
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                {NAV.map(({ href, label, icon: Icon }) => (
                  <AnimatedSidebarMenuItem key={label}>
                    <AnimatedSidebarMenuButton
                      href={`${base}${href}`}
                      isActive={isActive(href)}
                      icon={<Icon className="size-4" />}
                    >
                      {label}
                    </AnimatedSidebarMenuButton>
                  </AnimatedSidebarMenuItem>
                ))}
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>
        </AnimatedSidebarContent>

        <AnimatedSidebarFooter className="gap-1 border-none p-2">
          <AnimatedSidebarMenu>
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton
                href={`${base}/settings`}
                isActive={isActive("/settings")}
                icon={<Settings className="size-4" />}
              >
                Settings
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          </AnimatedSidebarMenu>
          <UserMenu name={displayName} email={session.data.user.email} avatar={user?.avatarUrl} />
        </AnimatedSidebarFooter>
        </div>
        <AnimatedSidebarRail />
      </AnimatedSidebar>

      <AnimatedSidebarInset className="min-h-dvh bg-background">
        <header className="chrome sticky top-0 z-20 flex h-12 items-center gap-2 px-3 md:hidden">
          <AnimatedSidebarTrigger className="text-muted-foreground hover:bg-muted" />
          <span className="truncate text-sm font-medium">{current.name}</span>
        </header>
        {/* Keyed by path: each view makes one quiet entrance; the shell never moves. */}
        <main key={pathname} className="view-enter mx-auto w-full max-w-5xl px-5 pb-24 pt-8 md:px-10 md:pt-14">
          {children}
        </main>
      </AnimatedSidebarInset>
    </AnimatedSidebarProvider>
  );
}

function WorkspaceSwitcher({ currentId, currentName }: { currentId: string; currentName: string }) {
  const router = useRouter();
  const { data: workspaces = [] } = useWorkspaces();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted">
            <Mark className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-[-0.01em] group-data-[state=collapsed]/sidebar:hidden">
            {currentName}
          </span>
          <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground group-data-[state=collapsed]/sidebar:hidden" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.id} onSelect={() => router.push(`/w/${w.id}`)}>
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            {w.id === currentId ? <Check aria-hidden className="text-muted-foreground" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/onboarding")}>
          <Plus aria-hidden />
          New workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ name, email, avatar }: { name: string; email: string; avatar?: string | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-3 overflow-hidden rounded-xl p-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar name={name} src={avatar} size={28} />
          <span className="min-w-0 flex-1 group-data-[state=collapsed]/sidebar:hidden">
            <span className="block truncate text-sm font-medium text-foreground">{name}</span>
            <span className="block truncate text-xs text-muted-foreground">{email}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-56">
        <DropdownMenuItem
          tone="destructive"
          onSelect={async () => {
            await signOut();
            qc.clear();
            router.replace("/sign-in");
          }}
        >
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
