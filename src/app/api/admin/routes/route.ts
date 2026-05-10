import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { AccessLevel } from "@prisma/client";

export const dynamic = "force-dynamic";

interface AdminRoute {
  path: string;
  title: string;
  description: string;
  icon: string;
}

// Lista estática de rotas admin (funciona em desenvolvimento e produção)
// ⚠️  IMPORTANTE: Ao criar nova rota em /src/app/admin/, SEMPRE adicionar aqui!
// 📋 Processo: 1) Criar /src/app/admin/nova-rota/page.tsx  2) Adicionar na lista abaixo
const ADMIN_ROUTES: AdminRoute[] = [
  {
    path: "/admin/sync-all",
    title: "Sincronização Geral",
    description: "Sincroniza contas, saldos e transações de todos os usuários",
    icon: "🔄",
  },
  {
    path: "/admin/test-splash",
    title: "Teste SplashScreen",
    description: "Teste e visualização da tela de carregamento do aplicativo",
    icon: "🖼️",
  },
  {
    path: "/admin/teste-categorizador",
    title: "Teste Categorizador",
    description: "Teste e validação do sistema de categorização de transações",
    icon: "🧪",
  },
  {
    path: "/admin/mcc-categorization",
    title: "Categorização MCC",
    description:
      "Revise e ajuste as categorizações automáticas dos códigos MCC",
    icon: "🏷️",
  },
  {
    path: "/admin/financas",
    title: "Dashboard admin",
    description: "Visualize dados financeiros de qualquer usuário",
    icon: "📊",
  },
  {
    path: "/admin/banner-users",
    title: "Monitorar consentimentos",
    description: "Veja quais usuários estão com consentimentos com problema",
    icon: "🚩",
  },
  {
    path: "/admin/analytics",
    title: "Análises de Gastos",
    description: "Gasto total, categorias e variações automáticas",
    icon: "📈",
  },
  {
    path: "/admin/teller-agent/conversas",
    title: "Teller Agent Conversas",
    description:
      "Revise conversas atuais do Teller Agent em modo somente leitura",
    icon: "💬",
  },
  // Adicione novas rotas admin aqui conforme necessário
  // Exemplo:
  // {
  //   path: "/admin/nova-ferramenta",
  //   title: "Nova Ferramenta",
  //   description: "Descrição da nova ferramenta",
  //   icon: "🔧",
  // },
];

export async function GET() {
  // Verificar se o usuário está autenticado e é admin
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Verificar se o usuário tem acesso de admin
  try {
    const user = await prisma.user.findUnique({
      where: { clerkId: session.userId },
      select: { accessLevel: true },
    });

    if (!user) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }

    if (user.accessLevel !== AccessLevel.ADMIN) {
      return new NextResponse("Forbidden: Admin access required", {
        status: 403,
      });
    }
  } catch (error) {
    console.error("Error checking user permissions:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  try {
    // Retorna lista estática na ordem definida
    console.log(`✅ Admin routes loaded: ${ADMIN_ROUTES.length} routes found`);

    return NextResponse.json({
      routes: ADMIN_ROUTES,
      count: ADMIN_ROUTES.length,
    });
  } catch (error) {
    console.error("Error loading admin routes:", error);
    return NextResponse.json(
      { error: "Erro ao carregar rotas admin" },
      { status: 500 }
    );
  }
}
