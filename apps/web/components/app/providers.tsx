"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import {
  AnimatedToastStack,
  type ToastInput,
  useAnimatedToastStack,
} from "@/components/motion/animated-toast-stack";
import { TooltipProvider } from "@/components/motion/tooltip";
import { ApiError } from "@/lib/api";

type Toast = (input: ToastInput) => string;
interface ToastApi {
  toast: Toast;
  update: (id: string, input: Partial<ToastInput>) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <Providers>");
  return ctx;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // Auth and permission failures won't fix themselves on retry.
            retry: (count, error) =>
              !(error instanceof ApiError && error.status < 500) && count < 2,
          },
        },
      }),
  );
  const stack = useAnimatedToastStack({ defaultDuration: 4200, limit: 4 });
  const { showToast, updateToast, dismissToast } = stack;
  const toast = useCallback<Toast>((input) => showToast(input), [showToast]);
  const api = useMemo<ToastApi>(
    () => ({ toast, update: updateToast, dismiss: dismissToast }),
    [toast, updateToast, dismissToast],
  );

  return (
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={api}>
        <TooltipProvider delay={500} skipDelay={400}>
          {children}
        </TooltipProvider>
        <AnimatedToastStack
          toasts={stack.toasts}
          onDismiss={dismissToast}
          onPause={stack.pause}
          onResume={stack.resume}
          position="bottom-center"
          fixed
        />
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}
