"use client";

import { ThemeProvider } from "./theme-provider";
import { Toaster } from "./ui/toaster";
import { ClerkProvider } from "@clerk/nextjs";
import { ptBR } from "@clerk/localizations";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Agentation } from "agentation";
import type { ComponentProps } from "react";
import { useState } from "react";
import { BankSelectionProvider } from "@/contexts/BankSelectionContext";
import { PostHogProvider } from "./PostHogProvider";
import { SyncJobProvider } from "@/contexts/sync-job-context";

export function ClientProviders({ children }: { children: React.ReactNode }) {
  const isDevelopment = process.env.NODE_ENV === "development";
  const localization = ptBR as unknown as ComponentProps<
    typeof ClerkProvider
  >["localization"];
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
              <SyncJobProvider>
                {children}
                <Toaster />
                {isDevelopment ? <Agentation /> : null}
              </SyncJobProvider>
            </ThemeProvider>
          </BankSelectionProvider>
        </QueryClientProvider>
      </ClerkProvider>
    </PostHogProvider>
  );
}
