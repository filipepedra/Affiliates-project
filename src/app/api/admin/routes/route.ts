import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

interface AdminRoute {
  path: string;
  title: string;
  description: string;
  icon: string;
}

// Mapeamento de rotas conhecidas com seus metadados
const routeMetadata: Record<string, Omit<AdminRoute, "path">> = {
  "mcc-categorization": {
    title: "Categorização MCC",
    description:
      "Revise e ajuste as categorizações automáticas dos códigos MCC",
    icon: "🏷️",
  },
  "teste-categorizador": {
    title: "Teste Categorizador",
    description: "Teste e validação do sistema de categorização de transações",
    icon: "🧪",
  },
  // Adicione novos metadados aqui conforme necessário
};

// Função para gerar metadados padrão baseado no nome da pasta
function generateDefaultMetadata(folderName: string): Omit<AdminRoute, "path"> {
  // Converte kebab-case para Title Case
  const title = folderName
    .split("-")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

  return {
    title,
    description: `Ferramenta administrativa: ${title}`,
    icon: "🛠️", // Ícone padrão
  };
}

export async function GET() {
  try {
    const adminPath = path.join(process.cwd(), "src", "app", "admin");

    // Verificar se o diretório admin existe
    if (!fs.existsSync(adminPath)) {
      return NextResponse.json({ routes: [] });
    }

    // Ler todas as entradas do diretório admin
    const entries = fs.readdirSync(adminPath, { withFileTypes: true });

    // Filtrar apenas diretórios que contêm page.tsx
    const adminRoutes: AdminRoute[] = entries
      .filter(entry => {
        if (!entry.isDirectory()) return false;

        // Verificar se existe page.tsx na pasta
        const pagePath = path.join(adminPath, entry.name, "page.tsx");
        return fs.existsSync(pagePath);
      })
      .map(entry => {
        const folderName = entry.name;
        const routePath = `/admin/${folderName}`;

        // Usar metadados conhecidos ou gerar padrão
        const metadata =
          routeMetadata[folderName] || generateDefaultMetadata(folderName);

        return {
          path: routePath,
          ...metadata,
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title)); // Ordenar alfabeticamente

    return NextResponse.json({ routes: adminRoutes });
  } catch (error) {
    console.error("Erro ao detectar rotas admin:", error);
    return NextResponse.json(
      { error: "Erro ao detectar rotas admin" },
      { status: 500 }
    );
  }
}
