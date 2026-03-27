"use client";

import { useMCCCategory } from "@/hooks/use-mcc-category";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { getCategoryBadgeStyle } from "@/lib/categories/category-style";

interface MCCCategoryDisplayProps {
  mccCode: string;
  showDescription?: boolean;
  showConfidence?: boolean;
  showReasoning?: boolean;
}

export function MCCCategoryDisplay({
  mccCode,
  showDescription = false,
  showConfidence = false,
  showReasoning = false,
}: MCCCategoryDisplayProps) {
  const { category, loading, error } = useMCCCategory(mccCode);

  if (loading) {
    return <Skeleton className="h-6 w-20" />;
  }

  if (error) {
    return <Badge variant="destructive">Erro</Badge>;
  }

  if (!category) {
    return <Badge variant="secondary">Não encontrado</Badge>;
  }

  const categoryBadgeStyle = getCategoryBadgeStyle(
    category.category,
    "expenses"
  );

  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.9) return { variant: "default" as const, text: "Alta" };
    if (confidence >= 0.7)
      return { variant: "secondary" as const, text: "Média" };
    return { variant: "destructive" as const, text: "Baixa" };
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge
          className={categoryBadgeStyle.className}
          style={categoryBadgeStyle.style}
        >
          {category.category}
        </Badge>

        {showConfidence && (
          <Badge
            variant={getConfidenceBadge(category.confidence).variant}
            className="text-xs"
          >
            {getConfidenceBadge(category.confidence).text} (
            {(category.confidence * 100).toFixed(0)}%)
          </Badge>
        )}

        {!category.verified && (
          <Badge variant="outline" className="text-xs">
            Não verificado
          </Badge>
        )}
      </div>

      {showDescription && (
        <p className="text-sm text-gray-600">
          <strong>MCC {mccCode}:</strong> {category.description}
        </p>
      )}

      {showReasoning && (
        <p className="text-xs text-gray-500">
          <strong>Motivo:</strong> {category.reasoning}
        </p>
      )}
    </div>
  );
}

// Componente para mostrar múltiplas categorias
interface MCCCategoriesListProps {
  mccCodes: string[];
  title?: string;
}

export function MCCCategoriesList({
  mccCodes,
  title = "Códigos MCC",
}: MCCCategoriesListProps) {
  return (
    <div className="space-y-4">
      {title && <h3 className="font-semibold">{title}</h3>}
      <div className="grid gap-3">
        {mccCodes.map(code => (
          <div
            key={code}
            className="flex items-center gap-3 p-3 border rounded-lg"
          >
            <span className="font-mono text-sm font-medium min-w-16">
              {code}
            </span>
            <MCCCategoryDisplay mccCode={code} showDescription showConfidence />
          </div>
        ))}
      </div>
    </div>
  );
}
