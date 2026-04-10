import { z } from "zod";
import { normalizeCategoryForStorage } from "@/lib/categories/category-display";
import { isValidExpenseCategory } from "@/lib/constants/expense-categories";
import { isValidIncomeCategory } from "@/lib/constants/income-categories";

export const MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH = 255;
export const MANUAL_TRANSACTION_MAX_LIMIT = 100;
export const MANUAL_TRANSACTION_DEFAULT_LIMIT = 50;
export const MANUAL_TRANSACTION_MAX_AMOUNT_CENTS = 2_147_483_647;
export const MANUAL_TRANSACTION_MAX_AMOUNT =
  MANUAL_TRANSACTION_MAX_AMOUNT_CENTS / 100;

export const MANUAL_TRANSACTION_TYPES = ["expense", "income"] as const;

export type ManualTransactionType = (typeof MANUAL_TRANSACTION_TYPES)[number];

export class ManualTransactionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManualTransactionValidationError";
  }
}

const manualTransactionTypeSchema = z.enum(MANUAL_TRANSACTION_TYPES, {
  errorMap: () => ({ message: "Tipo de transação inválido" }),
});

const manualTransactionAmountSchema = z
  .number({
    invalid_type_error: "Valor deve ser um número válido",
    required_error: "Valor é obrigatório",
  })
  .finite("Valor deve ser um número válido")
  .refine(value => value > 0, "Valor deve ser maior que zero")
  .refine(value => value <= MANUAL_TRANSACTION_MAX_AMOUNT, {
    message: "Valor excede o limite permitido para transações manuais",
  })
  .refine(value => /^\d+(\.\d{1,2})?$/.test(value.toString()), {
    message: "Valor deve ter no máximo 2 casas decimais",
  });

const manualTransactionDateSchema = z.coerce
  .date({
    invalid_type_error: "Data da transação inválida",
    required_error: "Data da transação é obrigatória",
  })
  .refine(value => !Number.isNaN(value.getTime()), "Data da transação inválida")
  .refine(value => value.getTime() <= Date.now(), {
    message: "Data da transação não pode estar no futuro",
  });

const manualTransactionFilterDateSchema = z.coerce
  .date({
    invalid_type_error: "Data inválida",
  })
  .refine(value => !Number.isNaN(value.getTime()), "Data inválida");

const DATE_ONLY_FILTER_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const manualTransactionDescriptionSchema = z
  .string({
    invalid_type_error: "Descrição é obrigatória",
    required_error: "Descrição é obrigatória",
  })
  .trim()
  .min(1, "Descrição é obrigatória")
  .max(
    MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH,
    `Descrição deve ter no máximo ${MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH} caracteres`
  );

const manualTransactionCategorySchema = z
  .string({
    invalid_type_error: "Categoria é obrigatória",
    required_error: "Categoria é obrigatória",
  })
  .trim()
  .min(1, "Categoria é obrigatória");

function isValidCategoryForType(
  type: ManualTransactionType,
  normalizedCategory: string
) {
  return type === "expense"
    ? isValidExpenseCategory(normalizedCategory)
    : isValidIncomeCategory(normalizedCategory);
}

function getCategoryErrorMessage(type: ManualTransactionType) {
  return type === "expense"
    ? "Categoria inválida para despesa"
    : "Categoria inválida para receita";
}

export const manualTransactionCreateSchema = z
  .object({
    type: manualTransactionTypeSchema,
    amount: manualTransactionAmountSchema,
    dateTime: manualTransactionDateSchema,
    description: manualTransactionDescriptionSchema,
    category: manualTransactionCategorySchema,
  })
  .superRefine((value, ctx) => {
    const normalizedCategory = normalizeCategoryForStorage(value.category);
    if (!isValidCategoryForType(value.type, normalizedCategory)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message: getCategoryErrorMessage(value.type),
      });
    }
  });

export const manualTransactionPatchSchema = z
  .object({
    type: manualTransactionTypeSchema.optional(),
    amount: manualTransactionAmountSchema.optional(),
    dateTime: manualTransactionDateSchema.optional(),
    description: manualTransactionDescriptionSchema.optional(),
    category: manualTransactionCategorySchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.type || !value.category) {
      return;
    }

    const normalizedCategory = normalizeCategoryForStorage(value.category);
    if (!isValidCategoryForType(value.type, normalizedCategory)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message: getCategoryErrorMessage(value.type),
      });
    }
  })
  .refine(
    payload => Object.values(payload).some(value => value !== undefined),
    "Informe ao menos um campo para atualizar"
  );

export type ManualTransactionCreateInput = z.infer<
  typeof manualTransactionCreateSchema
>;

export type ManualTransactionPatchInput = z.infer<
  typeof manualTransactionPatchSchema
>;

export function normalizeManualTransactionCategory(
  type: ManualTransactionType,
  category: string
) {
  const normalizedCategory = normalizeCategoryForStorage(category);

  if (!isValidCategoryForType(type, normalizedCategory)) {
    throw new ManualTransactionValidationError(getCategoryErrorMessage(type));
  }

  return normalizedCategory;
}

type ParsedManualTransactionListQuery = {
  type?: ManualTransactionType;
  from?: Date;
  to?: Date;
  limit: number;
  cursor?: string;
};

export type ParseManualTransactionListQueryResult =
  | { ok: true; data: ParsedManualTransactionListQuery }
  | { ok: false; error: string };

export function parseManualTransactionListQuery(
  searchParams: URLSearchParams
): ParseManualTransactionListQueryResult {
  const typeParam = searchParams.get("type");
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const cursor = searchParams.get("cursor") ?? undefined;
  const limitParam = searchParams.get("limit");
  let type: ManualTransactionType | undefined;
  if (typeParam !== null) {
    const parsedType = manualTransactionTypeSchema.safeParse(typeParam);
    if (!parsedType.success) {
      return { ok: false, error: "Tipo de transação inválido" };
    }

    type = parsedType.data;
  }

  let from: Date | undefined;
  if (fromParam !== null) {
    const parsedFrom = manualTransactionFilterDateSchema.safeParse(fromParam);
    if (!parsedFrom.success) {
      return { ok: false, error: "Parâmetro 'from' inválido" };
    }

    from = parsedFrom.data;
  }

  let to: Date | undefined;
  if (toParam !== null) {
    const parsedTo = manualTransactionFilterDateSchema.safeParse(toParam);
    if (!parsedTo.success) {
      return { ok: false, error: "Parâmetro 'to' inválido" };
    }

    to = DATE_ONLY_FILTER_PATTERN.test(toParam)
      ? new Date(`${toParam}T23:59:59.999Z`)
      : parsedTo.data;
  }

  if (from && to && from > to) {
    return { ok: false, error: "Intervalo de datas inválido" };
  }

  const parsedLimit =
    limitParam === null
      ? MANUAL_TRANSACTION_DEFAULT_LIMIT
      : Number.parseInt(limitParam, 10);
  if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
    return { ok: false, error: "Parâmetro 'limit' inválido" };
  }

  return {
    ok: true,
    data: {
      type,
      from,
      to,
      limit: Math.min(parsedLimit, MANUAL_TRANSACTION_MAX_LIMIT),
      cursor,
    },
  };
}
