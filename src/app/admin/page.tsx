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
import { useCurrentUser } from "@/hooks/use-current-user";

interface AdminRoute {
  path: string;
  title: string;
  description: string;
  icon: string;
}

export default function AdminPage() {
  const router = useRouter();
  const { user } = useCurrentUser();
  const [adminRoutes, setAdminRoutes] = useState<AdminRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
            {adminRoutes.map(route => (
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
            ))}
          </div>
        )}

        {/* Info Section */}
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="p-6">
            <div className="flex items-start gap-3">
              <div className="text-2xl">ℹ️</div>
              <div>
                <h3 className="font-semibold text-lg text-blue-800 mb-2">
                  Ferramentas Administrativas
                </h3>
                <p className="text-blue-700 text-sm">
                  Este painel centraliza todas as ferramentas administrativas do
                  sistema. Para adicionar uma nova ferramenta, crie a página em{" "}
                  <code className="bg-blue-100 px-1 rounded">
                    /src/app/admin/nova-rota/page.tsx
                  </code>{" "}
                  e adicione a rota na lista em{" "}
                  <code className="bg-blue-100 px-1 rounded">
                    /src/app/api/admin/routes/route.ts
                  </code>
                  .
                </p>
                <p className="text-blue-600 text-xs mt-2">
                  🛠️ Ferramentas configuradas estaticamente • 🔒 Acesso restrito
                  a administradores
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
