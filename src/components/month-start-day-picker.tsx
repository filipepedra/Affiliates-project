"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

interface MonthStartDayPickerProps {
  value: number;
  onChange: (value: number) => void;
  onSave?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
}

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export function MonthStartDayPicker({
  value,
  onChange,
  onSave,
  open,
  onOpenChange,
  trigger,
}: MonthStartDayPickerProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;
  const setIsOpen = isControlled ? onOpenChange || (() => {}) : setInternalOpen;

  useEffect(() => {
    if (isOpen && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const selectedIndex = value - 1;

      // Use double rAF to ensure layout is complete
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const itemElement = itemRefs.current[selectedIndex];
          if (!container || !itemElement) {
            return;
          }

          const containerHeight = container.clientHeight;
          const itemHeight = itemElement.offsetHeight;
          const itemOffset = itemElement.offsetTop;

          const targetScroll = Math.max(
            0,
            itemOffset - containerHeight / 2 + itemHeight / 2
          );

          container.scrollTo({ top: targetScroll, behavior: "auto" });
        });
      });
    }
  }, [isOpen, value]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleSelect = (day: number) => {
    onChange(day);
    // Auto-save when selecting only if onSave is provided
    if (onSave) {
      onSave();
      // Close drawer after a short delay to show the selection
      setTimeout(() => {
        setIsOpen(false);
      }, 300);
    } else {
      // Just close the drawer if no onSave handler
      setIsOpen(false);
    }
  };

  // Debounce onChange to avoid excessive updates during scrolling
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const debouncedOnChange = useCallback(
    (day: number) => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => {
        onChange(day);
      }, 150);
    },
    [onChange]
  );

  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const containerRect = container.getBoundingClientRect();
    const containerCenter = containerRect.top + containerRect.height / 2;

    // Find the item closest to center
    let closestElement: HTMLDivElement | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    itemRefs.current.forEach(item => {
      if (!item) return;

      const itemRect = item.getBoundingClientRect();
      const itemCenter = itemRect.top + itemRect.height / 2;
      const distance = Math.abs(itemCenter - containerCenter);

      if (distance < closestDistance) {
        closestDistance = distance;
        closestElement = item;
      }
    });

    if (closestElement) {
      const day = parseInt(
        (closestElement as HTMLDivElement).dataset.day || "1"
      );
      if (day !== value) {
        debouncedOnChange(day);
      }
    }
  }, [value, debouncedOnChange]);

  return (
    <>
      {trigger && (
        <div onClick={() => setIsOpen(true)} className="cursor-pointer">
          {trigger}
        </div>
      )}

      <Drawer open={isOpen} onOpenChange={setIsOpen}>
        <DrawerContent className="max-h-[80vh]">
          <div className="pb-8 pt-8">
            {/* Scrollable list container */}
            <div className="relative h-64 overflow-hidden">
              {/* Visual indicator for selected item - fixed at center */}
              <div className="absolute left-0 right-0 top-[104px] z-10 pointer-events-none">
                <div className="h-12 rounded-lg border-2 border-primary bg-primary/5" />
              </div>

              {/* Scrollable list */}
              <div
                ref={scrollContainerRef}
                onScroll={handleScroll}
                className="relative w-full h-full overflow-y-scroll snap-y snap-mandatory scrollbar-hide"
                style={{
                  scrollbarWidth: "none",
                  msOverflowStyle: "none",
                }}
              >
                {/* Spacer for visual balance - exactly half viewport minus half item height */}
                <div className="h-[104px]" />

                {DAYS.map((day, index) => (
                  <div
                    key={day}
                    ref={el => {
                      itemRefs.current[index] = el;
                    }}
                    data-day={day}
                    onClick={() => handleSelect(day)}
                    className={cn(
                      "snap-center h-12 flex items-center justify-center text-lg font-medium transition-all duration-200 cursor-pointer",
                      value === day
                        ? "text-primary font-semibold scale-110"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {String(day).padStart(2, "0")}
                  </div>
                ))}

                {/* Spacer for visual balance - exactly half viewport minus half item height */}
                <div className="h-[104px]" />
              </div>
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <style jsx global>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
      `}</style>
    </>
  );
}
