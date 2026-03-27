"use client";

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
    name: "Serviços",
    value: 164.08,
    percentage: 2,
    icon: VideoConference,
    backgroundColor: "#cdb3ca",
    progressColor: "#cdb3ca",
    progressWidth: 12,
  },
  {
    name: UNCATEGORIZED_LABEL,
    value: 159.52,
    percentage: 2,
    icon: GridNine,
    backgroundColor: "#d9d9d9",
    progressColor: "#d9d9d9",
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
    name: "Reembolsos e estornos",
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

// Mapeamento de ícones para categorias dinâmicas
export const getCategoryIcon = (
  categoryName: string,
  type?: "expenses" | "income"
): React.ComponentType<IconProps> => {
  // Tratamento especial para "Transferências" baseado no tipo
  if (categoryName === "Transferências" && type) {
    return type === "expenses" ? HandArrowUp : HandArrowDown;
  }

  const iconMap: Record<string, React.ComponentType<IconProps>> = {
    // Gastos
    Moradia: HouseLine,
    "Restaurantes e bares": ForkKnife,
    Mercado: Carrot,
    Compras: Tote,
    Transporte: Car,
    Educação: GraduationCap,
    Saúde: Pill,
    "Delivery de comida": Pizza,
    "Cuidados pessoais": HairDryer,
    "Serviços financeiros": Bank,
    "Taxas e tributos": Scales,
    "Lazer e cultura": Popcorn,
    Viagens: SuitcaseRolling,
    "Presentes e doações": Gift,
    Pets: PawPrint,
    Assinaturas: ArrowsClockwise,
    Serviços: VideoConference,
    Saques: Money,
    [UNCATEGORIZED_LABEL]: GridNine,

    // Receitas
    "Salário e renda": BuildingOffice,
    Rendimentos: ChartLineUp,
    "Cashback e pontos": Coins,
    "Reembolsos e estornos": ArrowBendUpLeft,
  };

  return iconMap[categoryName] || GridNine;
};

export const getCategoryColors = (
  categoryName: string,
  type?: "expenses" | "income"
) => {
  const colorMap: Record<
    string,
    { backgroundColor: string; progressColor: string; progressWidth: number }
  > = {
    // Gastos - Cores exatas do Figma
    Moradia: {
      backgroundColor: "#f2d6bb",
      progressColor: "#f2d6bb",
      progressWidth: 118, // Valor exato do Figma
    },
    "Restaurantes e bares": {
      backgroundColor: "#92b0ea",
      progressColor: "#92b0ea",
      progressWidth: 30, // Valor exato do Figma
    },
    Mercado: {
      backgroundColor: "#fc8e94", // Cor correta do Figma
      progressColor: "#fc8e94",
      progressWidth: 67, // Valor exato do Figma
    },
    Compras: {
      backgroundColor: "#7b89be", // Cor correta do Figma
      progressColor: "#7b89be",
      progressWidth: 30, // Valor exato do Figma
    },
    Transporte: {
      backgroundColor: "#e39382", // Cor correta do Figma
      progressColor: "#e39382",
      progressWidth: 28, // Valor exato do Figma
    },
    Educação: {
      backgroundColor: "#ffaa99", // Cor correta do Figma
      progressColor: "#ffaa99",
      progressWidth: 28, // Valor exato do Figma
    },
    Saúde: {
      backgroundColor: "#edb37d", // Cor correta do Figma
      progressColor: "#edb37d",
      progressWidth: 27, // Valor exato do Figma
    },
    "Delivery de comida": {
      backgroundColor: "#d86a84", // Cor correta do Figma
      progressColor: "#d86a84",
      progressWidth: 27, // Valor exato do Figma
    },
    "Cuidados pessoais": {
      backgroundColor: "#a8b6d3", // Cor correta do Figma
      progressColor: "#a8b6d3",
      progressWidth: 27, // Valor exato do Figma
    },
    "Serviços financeiros": {
      backgroundColor: "#e9b4b7", // Cor correta do Figma
      progressColor: "#e9b4b7",
      progressWidth: 20, // Valor exato do Figma
    },
    "Taxas e tributos": {
      backgroundColor: "#d1e4e2",
      progressColor: "#d1e4e2",
      progressWidth: 20, // Valor exato do Figma
    },
    "Lazer e cultura": {
      backgroundColor: "#9cddd5",
      progressColor: "#9cddd5",
      progressWidth: 20, // Valor exato do Figma
    },
    Viagens: {
      backgroundColor: "#c7ad97", // Cor correta do Figma
      progressColor: "#c7ad97",
      progressWidth: 20, // Valor exato do Figma
    },
    "Presentes e doações": {
      backgroundColor: "#ebd0b9", // Cor correta do Figma
      progressColor: "#ebd0b9",
      progressWidth: 12, // Valor exato do Figma
    },
    Pets: {
      backgroundColor: "#c8d6c2", // Cor correta do Figma
      progressColor: "#c8d6c2",
      progressWidth: 12, // Valor exato do Figma
    },
    Assinaturas: {
      backgroundColor: "#e4d8e3", // Cor correta do Figma
      progressColor: "#e4d8e3",
      progressWidth: 12, // Valor exato do Figma
    },
    Serviços: {
      backgroundColor: "#cdb3ca", // Cor correta do Figma
      progressColor: "#cdb3ca",
      progressWidth: 12, // Valor exato do Figma
    },
    Saques: {
      backgroundColor: "#95b787",
      progressColor: "#95b787",
      progressWidth: 9, // Valor exato do Figma
    },
    [UNCATEGORIZED_LABEL]: {
      backgroundColor: "#d9d9d9", // Cor correta do Figma
      progressColor: "#d9d9d9",
      progressWidth: 12, // Valor exato do Figma
    },

    // Receitas - Cores exatas do Figma
    "Salário e renda": {
      backgroundColor: "#D9D9D9",
      progressColor: "#D9D9D9",
      progressWidth: 73, // Valor exato do Figma
    },
    Rendimentos: {
      backgroundColor: "#7B89BE",
      progressColor: "#7B89BE",
      progressWidth: 38, // Valor exato do Figma
    },
    "Cashback e pontos": {
      backgroundColor: "#AECCA1",
      progressColor: "#AECCA1",
      progressWidth: 12, // Valor exato do Figma
    },
    "Reembolsos e estornos": {
      backgroundColor: "#C8D6C2",
      progressColor: "#C8D6C2",
      progressWidth: 12, // Valor exato do Figma
    },
    // Nota: "Sem categoria" e "Transferências" têm cores diferentes entre gastos e receitas
  };

  // Tratamento especial para "Transferências" baseado no tipo
  if (categoryName === "Transferências" && type) {
    const transferenciasColors = {
      expenses: {
        backgroundColor: "#d9d9d9",
        progressColor: "#d9d9d9",
        progressWidth: 12,
      },
      income: {
        backgroundColor: "#A8B6D3",
        progressColor: "#A8B6D3",
        progressWidth: 38,
      },
    };
    return transferenciasColors[type];
  }

  // Tratamento especial para "Sem categoria" baseado no tipo
  if (categoryName === UNCATEGORIZED_LABEL && type) {
    const otrosColors = {
      expenses: {
        backgroundColor: "#d9d9d9",
        progressColor: "#d9d9d9",
        progressWidth: 12,
      },
      income: {
        backgroundColor: "#A6A6A6",
        progressColor: "#A6A6A6",
        progressWidth: 12,
      },
    };
    return otrosColors[type];
  }

  return (
    colorMap[categoryName] || {
      backgroundColor: "#d1e4e2",
      progressColor: "#d1e4e2",
      progressWidth: 40,
    }
  );
};

export function CategoryList({
  type = "expenses",
  categories: dynamicCategories,
  onCategoryClick,
  selectedCategory = null,
}: CategoryListProps) {
  // Se categories dinâmicas foram fornecidas, usar elas; senão, usar hardcoded
  const isDynamic = !!dynamicCategories;
  const categories = isDynamic
    ? dynamicCategories
    : type === "income"
      ? incomeCategories
      : expenseCategories;

  // Se uma categoria está selecionada, não mostrar nada (header agora está no topo da página)
  if (selectedCategory) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      {categories.map((category, index) => {
        // Para dados dinâmicos, usar mapeamentos; para hardcoded, usar propriedades existentes
        const Icon = isDynamic
          ? getCategoryIcon(category.name, type)
          : (category as Category).icon;
        const colors = isDynamic
          ? getCategoryColors(category.name, type)
          : {
              backgroundColor: (category as Category).backgroundColor,
              progressColor: (category as Category).progressColor,
              progressWidth: (category as Category).progressWidth,
            };

        return (
          <div
            key={index}
            className="flex items-start gap-4 cursor-pointer hover:bg-gray-50 transition-colors rounded-lg p-2 -mx-2"
            onClick={() => onCategoryClick?.(category.name)}
          >
            {/* Icon Circle */}
            <div
              className="flex items-center justify-center w-9 h-9 rounded-full shrink-0"
              style={{ backgroundColor: colors.backgroundColor }}
            >
              <Icon size={24} weight="regular" className="text-black" />
            </div>

            {/* Content */}
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-4 mb-1.5">
                <div className="flex flex-col gap-1">
                  <p className="font-semibold text-sm text-black">
                    {category.name}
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
