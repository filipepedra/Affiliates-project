"use client";

import { useMemo } from "react";
import {
  HouseLine,
  ForkKnife,
  Carrot,
  Tote,
  Car,
  GraduationCap,
  Pill,
  Pizza,
  HairDryer,
  Bank,
  Scales,
  Popcorn,
  SuitcaseRolling,
  Gift,
  PawPrint,
  ArrowsClockwise,
  VideoConference,
  GridNine,
  HandArrowDown,
  HandArrowUp,
  Money,
  BuildingOffice,
  ChartLineUp,
  Coins,
  ArrowBendUpLeft,
} from "@phosphor-icons/react";
import type { IconProps } from "@phosphor-icons/react";
import { CategoryIcon } from "@/components/category-icon";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";
import { getCategoryColors } from "@/lib/categories/category-style";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

interface Category {
  name: string;
  value: number;
  percentage: number;
  icon: React.ComponentType<IconProps>;
  backgroundColor: string;
  progressColor: string;
  progressWidth: number;
}

const expenseCategories: Category[] = [
  {
    name: "Moradia",
    value: 2394.82,
    percentage: 30,
    icon: HouseLine,
    backgroundColor: "#f2d6bb",
    progressColor: "#f2d6bb",
    progressWidth: 118,
  },
  {
    name: "Restaurantes e bares",
    value: 1111.11,
    percentage: 15,
    icon: ForkKnife,
    backgroundColor: "#92b0ea",
    progressColor: "#92b0ea",
    progressWidth: 30,
  },
  {
    name: "Mercado",
    value: 481.57,
    percentage: 6,
    icon: Carrot,
    backgroundColor: "#fc8e94",
    progressColor: "#fc8e94",
    progressWidth: 67,
  },
  {
    name: "Compras",
    value: 469.99,
    percentage: 6,
    icon: Tote,
    backgroundColor: "#7b89be",
    progressColor: "#7b89be",
    progressWidth: 30,
  },
  {
    name: "Transporte",
    value: 401.89,
    percentage: 5,
    icon: Car,
    backgroundColor: "#e39382",
    progressColor: "#e39382",
    progressWidth: 28,
  },
  {
    name: "Educação",
    value: 397.0,
    percentage: 5,
    icon: GraduationCap,
    backgroundColor: "#ffaa99",
    progressColor: "#ffaa99",
    progressWidth: 28,
  },
  {
    name: "Saúde",
    value: 321.48,
    percentage: 4,
    icon: Pill,
    backgroundColor: "#edb37d",
    progressColor: "#edb37d",
    progressWidth: 27,
  },
  {
    name: "Delivery de comida",
    value: 318.92,
    percentage: 4,
    icon: Pizza,
    backgroundColor: "#d86a84",
    progressColor: "#d86a84",
    progressWidth: 27,
  },
  {
    name: "Cuidados pessoais",
    value: 324.0,
    percentage: 4,
    icon: HairDryer,
    backgroundColor: "#a8b6d3",
    progressColor: "#a8b6d3",
    progressWidth: 27,
  },
  {
    name: "Serviços financeiros",
    value: 243.85,
    percentage: 3,
    icon: Bank,
    backgroundColor: "#e9b4b7",
    progressColor: "#e9b4b7",
    progressWidth: 20,
  },
  {
    name: "Taxas e tributos",
    value: 236.71,
    percentage: 3,
    icon: Scales,
    backgroundColor: "#d1e4e2",
    progressColor: "#d1e4e2",
    progressWidth: 20,
  },
  {
    name: "Lazer e cultura",
    value: 241.29,
    percentage: 3,
    icon: Popcorn,
    backgroundColor: "#9cddd5",
    progressColor: "#9cddd5",
    progressWidth: 20,
  },
  {
    name: "Viagens",
    value: 239.66,
    percentage: 3,
    icon: SuitcaseRolling,
    backgroundColor: "#c7ad97",
    progressColor: "#c7ad97",
    progressWidth: 20,
  },
  {
    name: "Presentes e doações",
    value: 162.84,
    percentage: 2,
    icon: Gift,
    backgroundColor: "#ebd0b9",
    progressColor: "#ebd0b9",
    progressWidth: 12,
  },
  {
    name: "Pets",
    value: 159.99,
    percentage: 2,
    icon: PawPrint,
    backgroundColor: "#c8d6c2",
    progressColor: "#c8d6c2",
    progressWidth: 12,
  },
  {
    name: "Assinaturas",
    value: 163.0,
    percentage: 2,
    icon: ArrowsClockwise,
    backgroundColor: "#e4d8e3",
    progressColor: "#e4d8e3",
    progressWidth: 12,
  },
  {
    name: "Outros",
    value: 164.08,
    percentage: 2,
    icon: VideoConference,
    backgroundColor: "#cdb3ca",
    progressColor: "#cdb3ca",
    progressWidth: 12,
  },
  {
    name: "Transferências",
    value: 159.52,
    percentage: 2,
    icon: HandArrowUp,
    backgroundColor: "#d9d9d9",
    progressColor: "#d9d9d9",
    progressWidth: 12,
  },
  {
    name: "Saques",
    value: 80.0,
    percentage: 1,
    icon: Money,
    backgroundColor: "#95b787",
    progressColor: "#95b787",
    progressWidth: 9,
  },
];

const incomeCategories: Category[] = [
  {
    name: "Salário e renda",
    value: 2784.0,
    percentage: 30,
    icon: BuildingOffice,
    backgroundColor: "#D9D9D9",
    progressColor: "#D9D9D9",
    progressWidth: 73,
  },
  {
    name: "Rendimentos",
    value: 983.28,
    percentage: 14,
    icon: ChartLineUp,
    backgroundColor: "#7B89BE",
    progressColor: "#7B89BE",
    progressWidth: 38,
  },
  {
    name: "Transferências",
    value: 789.94,
    percentage: 12,
    icon: HandArrowDown,
    backgroundColor: "#A8B6D3",
    progressColor: "#A8B6D3",
    progressWidth: 38,
  },
  {
    name: "Cashback e pontos",
    value: 100.21,
    percentage: 1,
    icon: Coins,
    backgroundColor: "#AECCA1",
    progressColor: "#AECCA1",
    progressWidth: 12,
  },
  {
    name: "Estornos e reembolsos",
    value: 100.21,
    percentage: 1,
    icon: ArrowBendUpLeft,
    backgroundColor: "#C8D6C2",
    progressColor: "#C8D6C2",
    progressWidth: 12,
  },
  {
    name: UNCATEGORIZED_LABEL,
    value: 159.52,
    percentage: 2,
    icon: GridNine,
    backgroundColor: "#A6A6A6",
    progressColor: "#A6A6A6",
    progressWidth: 12,
  },
];

interface CategoryListProps {
  type?: "expenses" | "income";
  categories?: Array<{ name: string; value: number; percentage: number }>;
  onCategoryClick?: (categoryName: string) => void;
  selectedCategory?: string | null;
}

export function CategoryList({
  type = "expenses",
  categories: dynamicCategories,
  onCategoryClick,
  selectedCategory = null,
}: CategoryListProps) {
  const normalizedDynamicCategories = useMemo(() => {
    if (!dynamicCategories || selectedCategory) {
      return dynamicCategories;
    }

    const aggregatedByName = new Map<string, number>();
    for (const category of dynamicCategories) {
      const normalizedName = normalizeCategoryForDisplay(category.name);
      const previousValue = aggregatedByName.get(normalizedName) ?? 0;
      aggregatedByName.set(normalizedName, previousValue + category.value);
    }

    const total = Array.from(aggregatedByName.values()).reduce(
      (sum, value) => sum + value,
      0
    );

    return Array.from(aggregatedByName.entries())
      .map(([name, value]) => ({
        name,
        value,
        percentage: total > 0 ? Math.round((value / total) * 100) : 0,
      }))
      .sort((a, b) => b.value - a.value);
  }, [dynamicCategories, selectedCategory]);

  // Se categories dinâmicas foram fornecidas, usar elas; senão, usar hardcoded
  const isDynamic = !!dynamicCategories;
  const categories = isDynamic
    ? (normalizedDynamicCategories ?? [])
    : type === "income"
      ? incomeCategories
      : expenseCategories;

  // Se uma categoria está selecionada, não mostrar nada (header agora está no topo da página)
  if (selectedCategory) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      {categories.map(category => {
        const normalizedCategoryName = normalizeCategoryForDisplay(
          category.name
        );
        const colors = isDynamic
          ? getCategoryColors(normalizedCategoryName, type)
          : {
              backgroundColor: (category as Category).backgroundColor,
              progressColor: (category as Category).progressColor,
              progressWidth: (category as Category).progressWidth,
            };

        return (
          <div
            key={normalizedCategoryName}
            className="flex items-start gap-4 cursor-pointer hover:bg-gray-50 transition-colors rounded-lg p-2 -mx-2"
            onClick={() => onCategoryClick?.(normalizedCategoryName)}
          >
            {/* Icon Circle */}
            <CategoryIcon
              categoryName={normalizedCategoryName}
              type={type}
              size="lg"
              backgroundColor={colors.backgroundColor}
            />

            {/* Content */}
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-4 mb-1.5">
                <div className="flex flex-col gap-1">
                  <p className="font-semibold text-sm text-black">
                    {normalizedCategoryName}
                  </p>
                  {/* Progress Bar */}
                  <div
                    className="h-[9px] rounded-lg"
                    style={{
                      backgroundColor: colors.progressColor,
                      width: `${colors.progressWidth}px`,
                    }}
                  />
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold text-sm text-black whitespace-nowrap">
                    R$
                    {category.value.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </p>
                  <p className="font-medium text-xs text-black opacity-50 whitespace-nowrap">
                    {category.percentage}%
                  </p>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
