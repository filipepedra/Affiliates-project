"use client";

import { CategoryIcon } from "@/components/category-icon";
import { getCategoryColors } from "@/lib/categories/category-style";
import type { CategoryListItem } from "@/lib/categories/category-summary";

interface CategoryListProps {
  type?: "expenses" | "income";
  categories?: CategoryListItem[];
  onCategoryClick?: (categoryName: string) => void;
  selectedCategory?: string | null;
}

export function CategoryList({
  type = "expenses",
  categories,
  onCategoryClick,
  selectedCategory = null,
}: CategoryListProps) {
  if (selectedCategory) {
    return null;
  }

  if (!categories || categories.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      {categories.map(category => {
        const colors = getCategoryColors(category.name, type);

        return (
          <div
            key={category.name}
            className="flex items-start gap-4 cursor-pointer hover:bg-gray-50 transition-colors rounded-lg p-2 -mx-2"
            onClick={() => onCategoryClick?.(category.name)}
          >
            <CategoryIcon
              categoryName={category.name}
              type={type}
              size="lg"
              backgroundColor={colors.backgroundColor}
            />

            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-4 mb-1.5">
                <div className="flex flex-col gap-1">
                  <p className="font-semibold text-sm text-black">
                    {category.name}
                  </p>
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
