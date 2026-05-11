"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg font-medium">Algo deu errado</p>
      <p className="text-sm text-muted-foreground">
        Ocorreu um erro inesperado. Tente novamente ou volte ao início.
      </p>
      <div className="flex gap-3">
        <button
          onClick={reset}
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          Tentar novamente
        </button>
        <button
          onClick={() => router.replace("/sign-in")}
          className="rounded-md border px-4 py-2 text-sm"
        >
          Voltar ao início
        </button>
      </div>
    </div>
  );
}
