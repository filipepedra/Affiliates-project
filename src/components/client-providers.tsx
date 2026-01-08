"use client";

import { ThemeProvider } from "./theme-provider";
import { Toaster } from "./ui/toaster";
import { ClerkProvider } from "@clerk/nextjs";
import { ptBR } from "@clerk/localizations";
import type { LocalizationResource } from "@clerk/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { BankSelectionProvider } from "@/contexts/BankSelectionContext";
import { PostHogProvider } from "./PostHogProvider";

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export function ClientProviders({ children }: { children: React.ReactNode }) {
  const localization = ptBR as DeepPartial<LocalizationResource>;
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            retry: 1,
          },
        },
      })
  );

  return (
    <PostHogProvider>
      <ClerkProvider localization={localization} afterSignOutUrl="/sign-in">
        <QueryClientProvider client={queryClient}>
          <BankSelectionProvider>
            <ThemeProvider
              attribute="class"
              defaultTheme="light"
              enableSystem
              disableTransitionOnChange
            >
              {children}
              <Toaster />
            </ThemeProvider>
          </BankSelectionProvider>
        </QueryClientProvider>
      </ClerkProvider>
    </PostHogProvider>
  );
}
