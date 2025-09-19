"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useToast } from "@/hooks/use-toast";
import { AccessLevel } from "@prisma/client";

interface AdminLayoutProps {
  children: React.ReactNode;
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { user, isLoading } = useCurrentUser();

  useEffect(() => {
    // Se ainda está carregando, não fazer nada
    if (isLoading) return;

    // Se não há usuário ou não é admin, redirecionar
    if (!user || user.accessLevel !== AccessLevel.ADMIN) {
      toast({
        title: "Acesso Negado",
        description:
          "Você não tem permissão para acessar a área administrativa.",
        variant: "destructive",
      });
      router.push("/");
      return;
    }
  }, [user, isLoading, toast, router]);

  // Mostrar loading enquanto verifica
  if (isLoading || !user) {
    return (
      <div className="container mx-auto p-8">
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 mx-auto"></div>
            <p className="mt-4 text-gray-600">
              Verificando permissões administrativas...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Se não é admin, não mostrar nada (será redirecionado)
  if (user.accessLevel !== AccessLevel.ADMIN) {
    return null;
  }

  // Se chegou até aqui, é admin - renderizar conteúdo
  return <>{children}</>;
}
