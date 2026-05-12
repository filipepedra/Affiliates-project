"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useClerk, useSession, useUser } from "@clerk/nextjs";
import * as Sentry from "@sentry/nextjs";

import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { withAuth } from "@/hoc/withAuth";
import {
  attemptEmailCodeReverification,
  prepareEmailCodeReverification,
  startEmailCodeReverification,
} from "@/lib/clerk-reverification";
import { emitWebLogoutIntent } from "@/lib/mobile-bridge-events";

// Account used by Apple/Google App Review reviewers. Step-up auth is
// bypassed for this single identity so reviewers can exercise the delete
// flow without receiving the OTP email. Keep this string in sync with the
// reviewer credentials documented in the App Store submission notes.
//
// SECURITY notes:
// - The match also requires `primaryEmailAddress.verification.status ===
//   "verified"` (see `isReviewBypass` below). Email-only would be trivially
//   spoofable; requiring Clerk's own verification raises the bar to
//   "attacker controls the inbox", which is outside our threat model.
// - We intentionally key on the email string rather than a Clerk `userId`.
//   The reviewer account is created and deleted multiple times across
//   App Review cycles, so the `userId` rotates while the email stays fixed
//   — pinning to `userId` would require re-provisioning an env var every
//   cycle.
// - Clerk enforces email uniqueness, so the only way to "claim" this email
//   on our instance is to register + verify it before the reviewer does.
//   Mitigate by proactively keeping the reviewer account provisioned.
const REVIEW_BYPASS_EMAIL = "reviewuseteller@gmail.com";

// Defense-in-depth throttle on the "Reenviar código" button. Clerk also
// enforces server-side rate limits; this only governs the UI.
// Exported so tests can override the duration without coupling to wall-clock
// behavior of fake timers.
export const RESEND_COOLDOWN_SECONDS = 30;

// After this many failed OTP attempts the drawer resets to the `warn` step
// and the cached emailAddressId is dropped, forcing a fresh
// startVerification. Defense in depth against client-side brute-force
// (CWE-307); Clerk also enforces server-side rate limits.
export const MAX_OTP_ATTEMPTS = 5;

function isMobileWebView(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return Boolean(
    (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView
  );
}

function formatCooldown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `00:${String(safe).padStart(2, "0")}`;
}

type DeleteStep = "warn" | "verify";

function GerenciarContaPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();
  const { session } = useSession();
  const { openUserProfile, signOut } = useClerk();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [step, setStep] = useState<DeleteStep>("warn");
  const [code, setCode] = useState("");
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState(false);
  const [attemptCount, setAttemptCount] = useState(0);

  // Cache the emailAddressId resolved by the first startVerification call so
  // that subsequent resends only re-run prepareFirstFactorVerification.
  const cachedEmailAddressIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => {
      setResendCooldown(c => Math.max(0, c - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  useEffect(() => {
    if (!resendNotice) return;
    const id = window.setTimeout(() => setResendNotice(false), 3000);
    return () => window.clearTimeout(id);
  }, [resendNotice]);

  // Empty fallback would never be rendered: the verify step is only reached
  // after Clerk returned a usable email_code factor, which requires a
  // primaryEmailAddress on the user.
  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? "";
  // Bypass only matches if the primary email is Clerk-verified. The email
  // string alone is mutable; the verification status is the strongest
  // client-readable signal that Clerk confirmed ownership of the address.
  const isReviewBypass =
    user?.primaryEmailAddress?.emailAddress?.toLowerCase() ===
      REVIEW_BYPASS_EMAIL &&
    user?.primaryEmailAddress?.verification?.status === "verified";

  const resetDrawerState = () => {
    setStep("warn");
    setCode("");
    setVerifyError(null);
    setIsSendingCode(false);
    setIsDeleting(false);
    setResendCooldown(0);
    setResendNotice(false);
    setAttemptCount(0);
    cachedEmailAddressIdRef.current = null;
  };

  const handleDrawerOpenChange = (open: boolean) => {
    setConfirmOpen(open);
    if (!open) {
      resetDrawerState();
    }
  };

  const handleOpenClerkProfile = () => {
    openUserProfile();
  };

  // Runs `user.delete()` + signOut + bridge logout + redirect. Shared between
  // the post-reverification path and the App Review bypass. Resets local state
  // and shows a toast on failure.
  const runDeletePipeline = async () => {
    if (!user) return;
    try {
      // user.delete() triggers the Clerk `user.deleted` webhook handled at
      // src/app/api/webhooks/clerk/route.ts which invokes deleteUserData()
      // (src/lib/delete-user.ts) to cascade the Prisma User row, Open Finance
      // consents/tokens, credit cards, transactions and related data.
      await user.delete();
      try {
        await signOut();
      } catch (signOutError) {
        Sentry.captureException(signOutError, {
          tags: { component: "gerenciar-conta", phase: "post_delete_signout" },
        });
      }
      // Emit the logout intent only after deletion + signOut so the native
      // side does not race the Clerk request that needs the session cookie.
      emitWebLogoutIntent("user");
      if (isMobileWebView()) {
        return;
      }
      router.replace("/sign-up");
    } catch (error) {
      Sentry.captureException(error, {
        tags: { component: "gerenciar-conta", phase: "user_delete" },
      });
      console.error("[GERENCIAR_CONTA] account delete failed", error);
      setIsDeleting(false);
      setConfirmOpen(false);
      resetDrawerState();
      toast({
        title: "Não foi possível excluir",
        description:
          "Tente novamente em instantes. Se persistir, fale com o suporte.",
      });
    }
  };

  // Triggers Clerk session step-up. On first call: startVerification +
  // prepare. On subsequent calls (resend): prepare only, reusing the cached
  // emailAddressId. Returns true on success; on failure shows toast + Sentry.
  const requestVerificationCode = async (options: {
    isResend: boolean;
  }): Promise<boolean> => {
    if (!session || !user) return false;
    setIsSendingCode(true);
    setVerifyError(null);
    try {
      let emailAddressId = cachedEmailAddressIdRef.current;
      if (!emailAddressId) {
        const result = await startEmailCodeReverification(
          session,
          user.primaryEmailAddress?.id
        );
        emailAddressId = result.emailAddressId;
        cachedEmailAddressIdRef.current = emailAddressId;
      }
      await prepareEmailCodeReverification(session, emailAddressId);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      if (options.isResend) {
        setResendNotice(true);
      }
      return true;
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          component: "gerenciar-conta",
          phase: "reverification_prepare",
        },
      });
      console.error("[GERENCIAR_CONTA] reverification prepare failed", error);
      toast({
        title: "Não foi possível enviar o código",
        description:
          "Tente novamente em instantes. Se persistir, fale com o suporte.",
      });
      return false;
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleStartVerification = async () => {
    if (!user) return;
    if (isReviewBypass) {
      // App Review reviewer account: skip OTP entirely.
      setIsDeleting(true);
      await runDeletePipeline();
      return;
    }
    const ok = await requestVerificationCode({ isResend: false });
    if (ok) {
      setStep("verify");
    }
  };

  const handleResendCode = async () => {
    if (resendCooldown > 0) return;
    await requestVerificationCode({ isResend: true });
  };

  // Centralized failed-attempt handler. After MAX_OTP_ATTEMPTS, resets the
  // drawer to `warn` and drops the cached emailAddressId so the next try
  // triggers a fresh startVerification.
  const recordFailedAttempt = (message: string) => {
    const next = attemptCount + 1;
    setAttemptCount(next);
    setIsDeleting(false);
    if (next >= MAX_OTP_ATTEMPTS) {
      setStep("warn");
      setCode("");
      setVerifyError(null);
      cachedEmailAddressIdRef.current = null;
      setResendCooldown(0);
      toast({
        title: "Muitas tentativas",
        description:
          "Você atingiu o limite de tentativas. Tente novamente em alguns instantes.",
      });
      return;
    }
    setVerifyError(message);
  };

  const handleConfirmDelete = async () => {
    if (!user || !session || isDeleting) return;
    setVerifyError(null);
    setIsDeleting(true);
    try {
      const { complete } = await attemptEmailCodeReverification(
        session,
        code.trim()
      );
      if (!complete) {
        recordFailedAttempt("Código inválido. Tente novamente.");
        return;
      }
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          component: "gerenciar-conta",
          phase: "reverification_attempt",
        },
      });
      console.error("[GERENCIAR_CONTA] reverification attempt failed", error);
      recordFailedAttempt("Código inválido. Tente novamente.");
      return;
    }

    await runDeletePipeline();
  };

  const resendLabel =
    resendCooldown > 0
      ? `Reenviar (${formatCooldown(resendCooldown)})`
      : "Reenviar código";
  const isResendDisabled = isSendingCode || isDeleting || resendCooldown > 0;

  return (
    <Layout showTellerButton={false}>
      <div className="flex items-center justify-between pb-9">
        <TitleHeader
          titleText="Gerenciar conta"
          backButtonFunction={() => router.push("/")}
        />
      </div>

      <div className="mt-6 flex flex-col gap-3">
        <Button className="w-full" size="lg" onClick={handleOpenClerkProfile}>
          Editar perfil
        </Button>
        <Button
          className="w-full"
          size="lg"
          variant="outline"
          onClick={() => setConfirmOpen(true)}
          aria-label="Excluir conta — abrir confirmação"
        >
          Excluir Conta
        </Button>
      </div>

      <Drawer open={confirmOpen} onOpenChange={handleDrawerOpenChange}>
        <DrawerContent
          className="max-h-[90vh] px-0 after:hidden"
          stickyFooter={
            step === "warn" ? (
              <div className="flex w-full flex-col gap-2 px-6 pt-4 pb-6">
                <Button
                  className="w-full"
                  size="lg"
                  onClick={() => handleDrawerOpenChange(false)}
                  disabled={isDeleting}
                >
                  Cancelar
                </Button>
                <Button
                  className="w-full"
                  size="lg"
                  variant="outline"
                  onClick={handleStartVerification}
                  disabled={isSendingCode || isDeleting}
                  aria-label="Excluir conta — continuar"
                >
                  {isSendingCode || isDeleting ? (
                    <Spinner size="sm" />
                  ) : isReviewBypass ? (
                    "Excluir Conta"
                  ) : (
                    "Continuar"
                  )}
                </Button>
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2 px-6 pt-4 pb-6">
                <Button
                  className="w-full"
                  size="lg"
                  onClick={() => handleDrawerOpenChange(false)}
                  disabled={isDeleting}
                >
                  Cancelar
                </Button>
                <Button
                  className="w-full"
                  size="lg"
                  variant="outline"
                  onClick={handleConfirmDelete}
                  disabled={
                    isSendingCode || isDeleting || code.trim().length === 0
                  }
                  aria-label="Excluir conta — confirmar"
                >
                  {isDeleting ? <Spinner size="sm" /> : "Excluir Conta"}
                </Button>
              </div>
            )
          }
        >
          <DrawerHeader>
            <DrawerTitle>Excluir conta</DrawerTitle>
            {step === "warn" ? (
              <DrawerDescription className="px-6 text-sm text-muted-foreground">
                Esta ação é irreversível. Todos os seus dados — contas
                conectadas, transações, categorias, grupos de divisão e
                histórico — serão removidos permanentemente.
                {isReviewBypass
                  ? " Conta de revisão detectada — a exclusão será feita sem código de verificação."
                  : " Para continuar, vamos enviar um código de verificação para o seu email."}
              </DrawerDescription>
            ) : (
              <DrawerDescription className="px-6 text-sm text-muted-foreground">
                Para confirmar sua identidade, enviamos um código para{" "}
                <strong>{primaryEmail}</strong>. Digite-o abaixo para excluir a
                conta.
              </DrawerDescription>
            )}
          </DrawerHeader>

          {step === "verify" && (
            <div className="flex flex-col gap-3 px-6 pt-4">
              <Input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Código de verificação"
                value={code}
                onChange={event => {
                  setCode(event.target.value);
                  if (verifyError) setVerifyError(null);
                }}
                disabled={isSendingCode || isDeleting}
                aria-label="Código de verificação"
              />
              {verifyError && (
                <p className="text-sm text-destructive" role="alert">
                  {verifyError}
                </p>
              )}
              {resendNotice && (
                <p className="text-sm text-muted-foreground" role="status">
                  Código Reenviado
                </p>
              )}
              <button
                type="button"
                className="self-start text-sm text-muted-foreground underline disabled:opacity-50"
                onClick={handleResendCode}
                disabled={isResendDisabled}
              >
                {resendLabel}
              </button>
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

export default withAuth(GerenciarContaPage);
