"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          display: "flex",
          minHeight: "100vh",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "16px",
          padding: "24px",
          textAlign: "center",
          fontFamily: "sans-serif",
        }}
      >
        <p style={{ fontSize: "18px", fontWeight: 500, margin: 0 }}>
          Algo deu errado
        </p>
        <p style={{ fontSize: "14px", color: "#666", margin: 0 }}>
          Ocorreu um erro inesperado. Tente novamente ou volte ao início.
        </p>
        <div style={{ display: "flex", gap: "12px" }}>
          <button
            onClick={reset}
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              background: "#000",
              color: "#fff",
              border: "none",
              cursor: "pointer",
              fontSize: "14px",
            }}
          >
            Tentar novamente
          </button>
          <button
            onClick={() => (window.location.href = "/sign-in")}
            style={{
              padding: "8px 16px",
              borderRadius: "6px",
              background: "transparent",
              color: "#000",
              border: "1px solid #ccc",
              cursor: "pointer",
              fontSize: "14px",
            }}
          >
            Voltar ao início
          </button>
        </div>
      </body>
    </html>
  );
}
