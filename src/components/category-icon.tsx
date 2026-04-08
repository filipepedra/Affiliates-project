"use client";

import {
  getCategoryColors,
  getCategoryIcon,
} from "@/lib/categories/category-style";
import { normalizeCategoryForDisplay } from "@/lib/categories/category-display";

type CategoryIconSize = "sm" | "md" | "lg";
type CategoryIconWeight =
  | "thin"
  | "light"
  | "regular"
  | "bold"
  | "fill"
  | "duotone";

interface CategoryIconProps {
  categoryName: string;
  type?: "expenses" | "income";
  size?: CategoryIconSize;
  iconWeight?: CategoryIconWeight;
  showCircle?: boolean;
  backgroundColor?: string;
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
  iconWeight = "regular",
  showCircle = true,
  backgroundColor,
}: CategoryIconProps) {
  const normalizedCategoryName = normalizeCategoryForDisplay(categoryName);
  const Icon = getCategoryIcon(normalizedCategoryName, type);
  const config = SIZE_CONFIG[size];
  const resolvedBackgroundColor =
    backgroundColor ??
    getCategoryColors(normalizedCategoryName, type).backgroundColor;

  return (
    <span
      aria-hidden="true"
      className={
        showCircle
          ? "flex items-center justify-center rounded-full shrink-0"
          : "inline-flex items-center justify-center shrink-0"
      }
      style={{
        ...(showCircle
          ? {
              width: `${config.circle}px`,
              height: `${config.circle}px`,
              backgroundColor: resolvedBackgroundColor,
            }
          : { lineHeight: 0 }),
      }}
    >
      <Icon size={config.icon} weight={iconWeight} className="text-black" />
    </span>
  );
}
