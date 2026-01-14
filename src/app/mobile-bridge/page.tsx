"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useSignIn } from "@clerk/nextjs";

export default function MobileBridgePage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { signIn, isLoaded, setActive } = useSignIn();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ticket = searchParams.get("ticket");

    if (!ticket) {
      setError("Token invalido. Tente novamente.");
      return;
    }

    if (!isLoaded || !signIn || !setActive) return;

    const run = async () => {
      try {
        const result = await signIn.create({
          strategy: "ticket",
          ticket,
        });

        if (result.status === "complete" && result.createdSessionId) {
          await setActive({ session: result.createdSessionId });
          router.replace("/");
          return;
        }

        setError("Nao foi possivel autenticar. Tente novamente.");
      } catch (err) {
        console.error("[MOBILE_BRIDGE_PAGE] Ticket sign-in failed", err);
        setError("Nao foi possivel autenticar. Tente novamente.");
      }
    };

    run();
  }, [searchParams, isLoaded, signIn, setActive, router]);

  if (error) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background p-6">
        <p className="text-sm text-destructive">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-6">
      <p className="text-sm text-muted-foreground">Conectando...</p>
    </div>
  );
}
