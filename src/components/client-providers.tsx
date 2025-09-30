"use client";

import { ThemeProvider } from "./theme-provider";
import { Toaster } from "./ui/toaster";
import { ClerkProvider } from "@clerk/nextjs";
import { ptBR } from "@clerk/localizations";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { BankSelectionProvider } from "@/contexts/BankSelectionContext";

export function ClientProviders({ children }: { children: React.ReactNode }) {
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
    <ClerkProvider localization={ptBR} afterSignOutUrl="/sign-in">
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
  );
}
