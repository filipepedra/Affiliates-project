"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";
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
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { withAuth } from "@/hoc/withAuth";
import { emitWebLogoutIntent } from "@/lib/mobile-bridge-events";

function isMobileWebView(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return Boolean(
    (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView
  );
}

function GerenciarContaPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();
  const { openUserProfile, signOut } = useClerk();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleOpenClerkProfile = () => {
    openUserProfile();
  };

  const handleDelete = async () => {
    if (!user || isDeleting) {
      return;
    }
    setIsDeleting(true);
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
        // Native bridge will pick up the logout intent and reset to
        // NativeSignInScreen. No explicit redirect needed.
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
      toast({
        title: "Não foi possível excluir",
        description:
          "Tente novamente em instantes. Se persistir, fale com o suporte.",
      });
    }
  };

  return (
    <Layout showTellerButton={false}>
      <div className="flex items-center justify-between pb-9">
        <TitleHeader
          titleText="Gerenciar conta"
          backButtonFunction={() => router.push("/")}
        />
      </div>

      <div className="mt-6 flex flex-col gap-3">
        <Button
          className="w-full"
          size="lg"
          onClick={handleOpenClerkProfile}
        >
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

      <Drawer open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DrawerContent
          className="max-h-[90vh] px-0 after:hidden"
          stickyFooter={
            <div className="flex w-full flex-col gap-2 px-6 pt-4 pb-6">
              <Button
                className="w-full"
                size="lg"
                onClick={() => setConfirmOpen(false)}
                disabled={isDeleting}
              >
                Cancelar
              </Button>
              <Button
                className="w-full"
                size="lg"
                variant="outline"
                onClick={handleDelete}
                disabled={isDeleting}
                aria-label="Excluir conta — confirmar"
              >
                {isDeleting ? (
                  <Spinner size="sm" />
                ) : (
                  "Excluir Conta"
                )}
              </Button>
            </div>
          }
        >
          <DrawerHeader>
            <DrawerTitle>Excluir conta</DrawerTitle>
            <DrawerDescription className="px-6 text-sm text-muted-foreground">
              Esta ação é irreversível. Todos os seus dados — contas
              conectadas, transações, categorias, grupos de divisão e histórico
              — serão removidos permanentemente. Tem certeza que deseja
              continuar?
            </DrawerDescription>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>
    </Layout>
  );
}

export default withAuth(GerenciarContaPage);
