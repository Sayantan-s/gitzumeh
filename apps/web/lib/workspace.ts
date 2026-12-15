"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { api } from "./api";
import type { Me, Workspace } from "./types";

const LAST_KEY = "devtrack:last-workspace";

export const rememberWorkspace = (id: string) => {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {}
};
export const lastWorkspace = () => {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
};

export function useWorkspaceId() {
  return useParams<{ workspaceId: string }>().workspaceId;
}

/** Path inside the current workspace, e.g. `ws("/pull-requests")`. */
export function useWsPath() {
  const id = useWorkspaceId();
  return (path = "") => `/w/${id}${path}`;
}

export function useWorkspaces(enabled = true) {
  return useQuery({ queryKey: ["workspaces"], queryFn: () => api.get<Workspace[]>("/workspaces"), enabled });
}

export function useMe(enabled = true) {
  return useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/me"), enabled });
}

/** Workspace-scoped query key, so switching workspaces never shows another's cache. */
export function useWsKey() {
  const id = useWorkspaceId();
  return (...parts: unknown[]) => ["ws", id, ...parts];
}
