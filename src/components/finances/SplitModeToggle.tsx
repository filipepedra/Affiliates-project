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
      onValueChange={newValue => onChange(newValue as SplitViewMode)}
      className="w-full"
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
