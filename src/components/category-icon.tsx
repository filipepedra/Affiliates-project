"use client";

import {
  getCategoryColors,
  getCategoryIcon,
} from "@/lib/categories/category-style";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";

type CategoryIconSize = "sm" | "md" | "lg";

interface CategoryIconProps {
  categoryName: string;
  type?: "expenses" | "income";
  size?: CategoryIconSize;
  showCircle?: boolean;
  backgroundColor?: string;
  className?: string;
}

const SIZE_CONFIG: Record<CategoryIconSize, { circle: number; icon: number }> =
  {
    sm: { circle: 24, icon: 16 },
    md: { circle: 32, icon: 16 },
    lg: { circle: 36, icon: 24 },
  };

export function CategoryIcon({
  categoryName,
  type = "expenses",
  size = "md",
  showCircle = true,
  backgroundColor,
  className,
}: CategoryIconProps) {
  const normalizedCategoryName = normalizeCategoryForDisplay(categoryName);
  const Icon = getCategoryIcon(normalizedCategoryName, type);
  const config = SIZE_CONFIG[size];
  const resolvedBackgroundColor =
    backgroundColor ??
    getCategoryColors(normalizedCategoryName, type).backgroundColor;

  if (!showCircle) {
    return (
      <span
        aria-label={`Categoria: ${normalizedCategoryName}`}
        className={className}
        style={{ lineHeight: 0 }}
      >
        <Icon size={config.icon} weight="regular" className="text-black" />
      </span>
    );
  }

  return (
    <div
      aria-label={`Categoria: ${normalizedCategoryName}`}
      className={`flex items-center justify-center rounded-full shrink-0 ${className ?? ""}`.trim()}
      style={{
        width: `${config.circle}px`,
        height: `${config.circle}px`,
        backgroundColor: resolvedBackgroundColor,
      }}
    >
      <Icon size={config.icon} weight="regular" className="text-black" />
    </div>
  );
}
