"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { syncAllAccounts } from "@/lib/api";
import { useCurrentUser } from "@/hooks/use-current-user";
import { AccessLevel } from "@prisma/client";

interface AdminRoute {
  path: string;
  title: string;
  description: string;
  icon: string;
}

export default function AdminPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useCurrentUser();
  const [adminRoutes, setAdminRoutes] = useState<AdminRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Carregar rotas automaticamente
  useEffect(() => {
    const loadAdminRoutes = async () => {
      try {
        setLoading(true);
        const response = await fetch("/api/admin/routes");
        const data = await response.json();

        if (response.ok) {
          setAdminRoutes(data.routes);
        } else {
          setError(data.error || "Erro ao carregar rotas");
        }
      } catch (err) {
        setError("Erro de conexão ao carregar rotas");
        console.error("Erro ao carregar rotas admin:", err);
      } finally {
        setLoading(false);
      }
    };

    loadAdminRoutes();
  }, [user]);

  const handleNavigate = (path: string) => {
    router.push(path);
  };

  const handleSyncAllAccounts = async () => {
    try {
      setSyncing(true);
      const response = await syncAllAccounts();

      if (response.status === "completed") {
        toast({
          title: "Sincronização concluída",
          description: response.message,
        });
      } else {
        toast({
          title: "Erro ao sincronizar todas as contas",
          description: response.message,
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Erro ao sincronizar todas as contas",
        description:
          error instanceof Error ? error.message : "Erro desconhecido",
        variant: "destructive",
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="text-center md:text-left">
              <h1 className="text-4xl font-bold">🛠️ Painel Administrativo</h1>
              <p className="text-lg text-gray-600">
                Ferramentas e utilitários para gerenciar o sistema
              </p>
            </div>

            {/* Botão de Sincronização - Apenas para admins */}
            {user?.accessLevel === AccessLevel.ADMIN && (
              <Card className="border-green-200 bg-green-50">
                <CardContent className="p-4">
                  <div className="flex flex-col items-center gap-3">
                    <h3 className="font-semibold text-green-800 text-sm">
                      🔄 Sincronização Geral
                    </h3>
                    <Button
                      onClick={handleSyncAllAccounts}
                      disabled={syncing}
                      className="bg-green-600 hover:bg-green-700 text-white min-w-48"
                      size="sm"
                    >
                      <RefreshCw
                        className={`w-4 h-4 mr-2 ${syncing ? "animate-spin" : ""}`}
                      />
                      {syncing
                        ? "Sincronizando..."
                        : "Sincronizar Todas as Contas"}
                    </Button>
                    <p className="text-xs text-green-700 text-center">
                      Sincroniza contas, saldos e transações de todos os
                      usuários
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 mx-auto"></div>
              <p className="mt-4 text-gray-600">
                Carregando ferramentas administrativas...
              </p>
            </div>
          </div>
        )}

        {/* Error State */}
        {error && (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="p-6">
              <div className="flex items-center gap-3">
                <div className="text-2xl">❌</div>
                <div>
                  <h3 className="font-semibold text-lg text-red-800 mb-1">
                    Erro ao Carregar
                  </h3>
                  <p className="text-red-700 text-sm">{error}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Admin Routes Grid */}
        {!loading && !error && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {adminRoutes.length === 0 ? (
              <Card className="col-span-full border-yellow-200 bg-yellow-50">
                <CardContent className="p-8 text-center">
                  <div className="text-4xl mb-4">🔍</div>
                  <h3 className="font-semibold text-lg text-yellow-800 mb-2">
                    Nenhuma Ferramenta Encontrada
                  </h3>
                  <p className="text-yellow-700 text-sm">
                    Não foram encontradas ferramentas administrativas. Crie uma
                    pasta com page.tsx dentro de /src/app/admin/ para adicionar
                    novas ferramentas.
                  </p>
                </CardContent>
              </Card>
            ) : (
              adminRoutes.map(route => (
                <Card
                  key={route.path}
                  className="hover:shadow-lg transition-shadow duration-200 cursor-pointer"
                  onClick={() => handleNavigate(route.path)}
                >
                  <CardHeader className="text-center pb-4">
                    <div className="text-4xl mb-2">{route.icon}</div>
                    <CardTitle className="text-xl">{route.title}</CardTitle>
                    <CardDescription className="text-sm">
                      {route.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <Button
                      className="w-full"
                      onClick={e => {
                        e.stopPropagation();
                        handleNavigate(route.path);
                      }}
                    >
                      Acessar
                    </Button>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        )}

        {/* Info Section */}
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="p-6">
            <div className="flex items-start gap-3">
              <div className="text-2xl">ℹ️</div>
              <div>
                <h3 className="font-semibold text-lg text-blue-800 mb-2">
                  Detecção Automática de Ferramentas
                </h3>
                <p className="text-blue-700 text-sm">
                  Este painel detecta automaticamente todas as ferramentas
                  administrativas disponíveis. Para adicionar uma nova
                  ferramenta, basta criar uma pasta dentro de{" "}
                  <code className="bg-blue-100 px-1 rounded">
                    /src/app/admin/
                  </code>
                  com um arquivo{" "}
                  <code className="bg-blue-100 px-1 rounded">page.tsx</code>.
                </p>
                <p className="text-blue-600 text-xs mt-2">
                  🔄 As ferramentas são carregadas dinamicamente • 🔒 Acesso
                  restrito a administradores
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
