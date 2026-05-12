"use client";

import { useRef, useState } from "react";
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

function isMobileWebView(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return Boolean(
    (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView
  );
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

  // Cache the emailAddressId resolved by the first startVerification call so
  // that subsequent resends only re-run prepareFirstFactorVerification.
  const cachedEmailAddressIdRef = useRef<string | null>(null);

  const resetDrawerState = () => {
    setStep("warn");
    setCode("");
    setVerifyError(null);
    setIsSendingCode(false);
    setIsDeleting(false);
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

  // Triggers Clerk session step-up. On first call: startVerification +
  // prepare. On subsequent calls (resend): prepare only, reusing the cached
  // emailAddressId. Returns true on success; on failure shows toast + Sentry.
  const requestVerificationCode = async (): Promise<boolean> => {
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
    const ok = await requestVerificationCode();
    if (ok) {
      setStep("verify");
    }
  };

  const handleResendCode = async () => {
    await requestVerificationCode();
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
        setVerifyError("Código inválido. Tente novamente.");
        setIsDeleting(false);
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
      setVerifyError("Código inválido. Tente novamente.");
      setIsDeleting(false);
      return;
    }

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

  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? "seu email";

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
                  {isSendingCode ? <Spinner size="sm" /> : "Continuar"}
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
                histórico — serão removidos permanentemente. Para continuar,
                vamos enviar um código de verificação para o seu email.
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
              <button
                type="button"
                className="self-start text-sm text-muted-foreground underline disabled:opacity-50"
                onClick={handleResendCode}
                disabled={isSendingCode || isDeleting}
              >
                Reenviar código
              </button>
            </div>
          )}
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

export default withAuth(GerenciarContaPage);
