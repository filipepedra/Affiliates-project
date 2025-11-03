import { useState, useEffect, useMemo } from "react";
import { getLastMonthWithData } from "@/lib/utils";

export function useInitialMonth(
  chartData: { total: number }[],
  defaultMonth: number = 5
) {
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [initialized, setInitialized] = useState(false);

  // Initialize selected month based on last month with data
  useEffect(() => {
    if (!initialized && chartData.length > 0) {
      const lastMonthWithData = getLastMonthWithData(chartData);
      setSelectedMonth(lastMonthWithData);
      setInitialized(true);
    }
  }, [chartData, initialized]);

  // Clamp selected month index to valid range when data changes
  // Return null if chartData is empty to prevent invalid hook calls
  const validatedMonth = useMemo(() => {
    if (chartData.length === 0) {
      return null;
    }
    return Math.min(selectedMonth, Math.max(0, chartData.length - 1));
  }, [selectedMonth, chartData.length]);

  return [validatedMonth, setSelectedMonth] as const;
}
