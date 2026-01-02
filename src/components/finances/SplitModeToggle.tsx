"use client";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SplitViewMode, SPLIT_VIEW_MODE_LABELS } from "@/lib/split-view-utils";

interface SplitModeToggleProps {
  value: SplitViewMode;
  onChange: (value: SplitViewMode) => void;
}

const TAB_ORDER: SplitViewMode[] = ["mine", "shared", "mine-and-shared"];

export function SplitModeToggle({ value, onChange }: SplitModeToggleProps) {
  return (
    <Tabs
      value={value}
      onValueChange={newValue => {
        if (TAB_ORDER.includes(newValue as SplitViewMode)) {
          onChange(newValue as SplitViewMode);
        } else {
          console.warn("[SplitModeToggle] Invalid split mode value", newValue);
        }
      }}
      className="w-full"
      aria-label="Filtro de visualização de despesas"
    >
      <TabsList className="w-full">
        {TAB_ORDER.map(mode => (
          <TabsTrigger
            key={mode}
            value={mode}
            className="flex-1 text-xs sm:text-sm"
          >
            {SPLIT_VIEW_MODE_LABELS[mode]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
