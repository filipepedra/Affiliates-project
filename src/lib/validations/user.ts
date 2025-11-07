import { z } from "zod";

/**
 * Schema for validating monthStartDay
 * Validates that the value is a number between 1 and 28
 */
export const monthStartDaySchema = z
  .number()
  .int()
  .min(1, "monthStartDay must be at least 1")
  .max(28, "monthStartDay must be at most 28");

/**
 * Schema for validating monthStartDay as optional
 */
export const optionalMonthStartDaySchema = monthStartDaySchema.optional();

