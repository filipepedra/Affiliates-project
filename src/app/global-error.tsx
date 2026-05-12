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
      <head>
        <style>{`button:focus-visible { outline: 2px solid #000; outline-offset: 2px; }`}</style>
      </head>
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
          // Explicit colors needed: global-error renders outside the root layout, so
          // Tailwind/theme tokens and CSS variables are not available here.
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          backgroundColor: "#fff",
          color: "#000",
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
            type="button"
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
            type="button"
            // window.location.replace keeps the error page out of browser history;
            // window.location is used instead of router.push because the Next router
            // context may be broken when this boundary fires.
            // Redirects to the public app entry point so deleted-account users
            // land on sign-up rather than an internal route they can't access.
            onClick={() =>
              window.location.replace("https://app.useteller.com.br/sign-up")
            }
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
            Ir para o Teller
          </button>
        </div>
      </body>
    </html>
  );
}
