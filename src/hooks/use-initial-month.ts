import { useState, useEffect, useMemo, useRef } from "react";
import { getLastMonthWithData } from "@/lib/utils";

export function useInitialMonth(
  chartData: { total: number }[],
  defaultMonth: number = 5
) {
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const hasInitializedRef = useRef(false);
  const previousLengthRef = useRef(chartData.length);
  const previousDataRef = useRef(chartData);

  // Initialize selected month based on last month with data
  useEffect(() => {
    // Reset initialization flag when data is cleared and reloaded
    // Detect significant changes:
    // 1. Data length changes from 0 to > 0 (data loaded)
    // 2. Data length changes from > 0 to 0 (data cleared)
    // 3. Array reference changes completely (new data set)
    const lengthChangedSignificantly =
      previousLengthRef.current === 0 && chartData.length > 0;
    const dataWasCleared =
      previousLengthRef.current > 0 && chartData.length === 0;
    const dataReferenceChanged = previousDataRef.current !== chartData;

    if (lengthChangedSignificantly || dataWasCleared || dataReferenceChanged) {
      hasInitializedRef.current = false;
    }

    previousLengthRef.current = chartData.length;
    previousDataRef.current = chartData;

    if (!hasInitializedRef.current && chartData.length > 0) {
      const lastMonthWithData = getLastMonthWithData(chartData);
      setSelectedMonth(lastMonthWithData);
      hasInitializedRef.current = true;
    }
  }, [chartData]);

  // Clamp selected month index to valid range when data changes
  // Return null if chartData is empty to prevent invalid hook calls
  const validatedMonth = useMemo(() => {
    if (chartData.length === 0) {
      return null;
    }
    // Clamp to upper bound of array index (chartData.length - 1 is always >= 0 at this point)
    return Math.min(selectedMonth, chartData.length - 1);
  }, [selectedMonth, chartData.length]);

  return [validatedMonth, setSelectedMonth] as const;
}
