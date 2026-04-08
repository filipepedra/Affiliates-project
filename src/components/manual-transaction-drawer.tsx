"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { type Resolver, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { CheckCircle } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/empty-state";
import { useCreateManualTransaction } from "@/hooks/use-create-manual-transaction";
import {
  TransactionTypeToggle,
  type TransactionTypeToggleValue,
} from "@/components/finances/TransactionTypeToggle";
import { CategoryIcon } from "@/components/category-icon";
import {
  EXPENSE_CATEGORIES,
  isValidExpenseCategory,
} from "@/lib/constants/expense-categories";
import {
  INCOME_CATEGORIES,
  isValidIncomeCategory,
} from "@/lib/constants/income-categories";
import {
  MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH,
  MANUAL_TRANSACTION_TYPES,
  type ManualTransactionType,
} from "@/lib/validations/manual-transactions";

function getTodayInputDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function buildDefaultFormValues(): ManualTransactionFormValues {
  return {
    type: "expense",
    amount: "",
    date: getTodayInputDate(),
    description: "",
    category: "",
  };
}

const MANUAL_TYPE_TO_TOGGLE_VALUE: Record<
  ManualTransactionType,
  TransactionTypeToggleValue
> = {
  expense: "DEBITO",
  income: "CREDITO",
};

const TOGGLE_VALUE_TO_MANUAL_TYPE: Record<
  TransactionTypeToggleValue,
  ManualTransactionType
> = {
  DEBITO: "expense",
  CREDITO: "income",
};

function isManualTransactionType(
  value: string
): value is ManualTransactionType {
  return MANUAL_TRANSACTION_TYPES.includes(value as ManualTransactionType);
}

export function normalizeAmountInput(value: string) {
  return value.trim().replace(/\./g, "").replace(/,/g, ".");
}

function formatMoneyInput(value: string) {
  const digitsOnly = value.replace(/\D/g, "");

  if (!digitsOnly) {
    return "";
  }

  const amount = Number(digitsOnly) / 100;
  return amount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseLocalDateInput(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);

  const localStartOfDay = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(localStartOfDay.getTime()) ||
    localStartOfDay.getFullYear() !== year ||
    localStartOfDay.getMonth() !== month - 1 ||
    localStartOfDay.getDate() !== day
  ) {
    return null;
  }

  return localStartOfDay;
}

function isDateInFuture(value: Date) {
  const selectedDate = new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    0,
    0,
    0,
    0
  );
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  return selectedDate.getTime() > endOfToday.getTime();
}

function isCategoryValidForType(type: ManualTransactionType, category: string) {
  return type === "expense"
    ? isValidExpenseCategory(category)
    : isValidIncomeCategory(category);
}

const manualTransactionFormSchema = z
  .object({
    type: z.enum(MANUAL_TRANSACTION_TYPES, {
      message: "Tipo de transação inválido",
    }),
    amount: z.string().trim().min(1, "Valor é obrigatório"),
    date: z.string().trim().min(1, "Data é obrigatória"),
    description: z
      .string()
      .trim()
      .min(1, "Descrição é obrigatória")
      .max(
        MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH,
        `Descrição deve ter no máximo ${MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH} caracteres`
      ),
    category: z.string().trim().min(1, "Categoria é obrigatória"),
  })
  .superRefine((values, ctx) => {
    const normalizedAmount = normalizeAmountInput(values.amount);
    if (!/^\d+(\.\d{1,2})?$/.test(normalizedAmount)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Valor deve ter no máximo 2 casas decimais",
      });
    } else if (Number(normalizedAmount) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "Valor deve ser maior que zero",
      });
    }

    const parsedDate = parseLocalDateInput(values.date);
    if (!parsedDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date"],
        message: "Data da transação inválida",
      });
    } else if (isDateInFuture(parsedDate)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date"],
        message: "Data da transação não pode estar no futuro",
      });
    }

    if (!isManualTransactionType(values.type)) {
      return;
    }

    if (!isCategoryValidForType(values.type, values.category)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["category"],
        message:
          values.type === "expense"
            ? "Categoria inválida para despesa"
            : "Categoria inválida para receita",
      });
    }
  });

type ManualTransactionFormValues = z.input<typeof manualTransactionFormSchema>;
type ManualTransactionSubmitValues = z.output<
  typeof manualTransactionFormSchema
>;
const manualTransactionResolver = zodResolver(
  manualTransactionFormSchema
) as Resolver<
  ManualTransactionFormValues,
  undefined,
  ManualTransactionSubmitValues
>;

type ManualTransactionDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
type ManualTransactionDrawerStep = "form" | "success";

export function getFieldFromErrorMessage(message: string) {
  if (message.startsWith("Tipo")) return "type";
  if (message.startsWith("Valor")) return "amount";
  if (message.startsWith("Data")) return "date";
  if (message.startsWith("Descrição")) return "description";
  if (message.startsWith("Categoria")) return "category";
  return null;
}

function buildManualTransactionPayload(values: ManualTransactionSubmitValues) {
  const parsedDate = parseLocalDateInput(values.date);
  if (!parsedDate) {
    throw new Error("Data da transação inválida");
  }

  return {
    type: values.type,
    amount: Number(normalizeAmountInput(values.amount)),
    dateTime: parsedDate.toISOString(),
    description: values.description.trim(),
    category: values.category.trim(),
  };
}

function getRootSubmitErrorMessage() {
  return "Não foi possível criar a transação manual. Tente novamente.";
}

const FIELD_ERROR_MESSAGES = {
  type: "Tipo de transação inválido",
  amount: "Valor inválido. Revise o valor informado.",
  date: "Data da transação inválida",
  description: "Descrição inválida. Revise o texto informado.",
  category: "Categoria inválida para este tipo de transação",
} as const;

export function ManualTransactionDrawer({
  open,
  onOpenChange,
}: ManualTransactionDrawerProps) {
  const { createManualTransaction, isLoading } = useCreateManualTransaction();
  const [step, setStep] = useState<ManualTransactionDrawerStep>("form");

  const form = useForm<
    ManualTransactionFormValues,
    undefined,
    ManualTransactionSubmitValues
  >({
    defaultValues: buildDefaultFormValues(),
    resolver: manualTransactionResolver,
  });

  const selectedType = useWatch({
    control: form.control,
    name: "type",
  });
  const selectedCategory = useWatch({
    control: form.control,
    name: "category",
  });

  const categoryOptions = useMemo(() => {
    if (selectedType === "expense") {
      return EXPENSE_CATEGORIES;
    }

    if (selectedType === "income") {
      return INCOME_CATEGORIES;
    }

    return [];
  }, [selectedType]);
  const categoryIconType = selectedType === "income" ? "income" : "expenses";

  const resetForm = () => {
    form.reset(buildDefaultFormValues());
  };

  useEffect(() => {
    if (
      !isManualTransactionType(selectedType) ||
      !selectedCategory ||
      isCategoryValidForType(selectedType, selectedCategory)
    ) {
      return;
    }

    form.setValue("category", "", {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: false,
    });

    if (form.formState.isSubmitted) {
      void form.trigger("category");
    }
  }, [form, form.formState.isSubmitted, selectedCategory, selectedType]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm();
      setStep("form");
    }

    onOpenChange(nextOpen);
  };

  const onSubmit = async (values: ManualTransactionSubmitValues) => {
    form.clearErrors("root");

    const payload = buildManualTransactionPayload(values);

    try {
      await createManualTransaction(payload);
      setStep("success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const field = getFieldFromErrorMessage(message);

      if (field) {
        form.setError(field, {
          type: "server",
          message: FIELD_ERROR_MESSAGES[field],
        });
        return;
      }

      form.setError("root", {
        type: "server",
        message: getRootSubmitErrorMessage(),
      });
    }
  };

  return (
    <Drawer open={open} onOpenChange={handleOpenChange}>
      <DrawerContent
        className="max-h-[92vh] overflow-hidden px-0 md:px-0 lg:px-0"
        stickyFooter={
          step === "form" ? (
            <div className="space-y-3">
              {form.formState.errors.root?.message ? (
                <p
                  className="text-sm font-medium text-destructive"
                  role="alert"
                >
                  {form.formState.errors.root.message}
                </p>
              ) : null}
              <Button
                type="submit"
                form="manual-transaction-form"
                className="w-full"
                disabled={isLoading}
              >
                {isLoading ? "Adicionando..." : "Adicionar"}
              </Button>
            </div>
          ) : undefined
        }
      >
        {step === "success" ? (
          <div className="relative px-6 pt-6 pb-8 md:px-[10%] lg:px-[30%]">
            <EmptyState
              icon={<CheckCircle className="h-8 w-8 text-green-600" />}
              titleText="Transação adicionada"
              bodyText="A transação foi adicionada com sucesso."
            />
          </div>
        ) : (
          <>
            <DrawerHeader className="px-6 pt-8 pb-6 text-center md:px-[10%] lg:px-[30%]">
              <DrawerTitle>Adicionar transação manual</DrawerTitle>
            </DrawerHeader>

            <div className="overflow-y-auto">
              <Form {...form}>
                <form
                  id="manual-transaction-form"
                  className="space-y-4 px-6 pb-6 md:px-[10%] lg:px-[30%]"
                  noValidate
                  onSubmit={form.handleSubmit(onSubmit)}
                >
                  <FormField
                    control={form.control}
                    name="type"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="sr-only">Tipo</FormLabel>
                        <FormControl>
                          <TransactionTypeToggle
                            value={
                              isManualTransactionType(field.value)
                                ? MANUAL_TYPE_TO_TOGGLE_VALUE[field.value]
                                : MANUAL_TYPE_TO_TOGGLE_VALUE.expense
                            }
                            onChange={value => {
                              field.onChange(
                                TOGGLE_VALUE_TO_MANUAL_TYPE[value]
                              );
                            }}
                            debitLabel="Despesa"
                            creditLabel="Receita"
                            ariaLabel="Tipo da transação manual"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="date"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="sr-only">Data</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type="date"
                              disabled={isLoading}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="amount"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="sr-only">Valor</FormLabel>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                              R$
                            </span>
                            <FormControl>
                              <Input
                                type="text"
                                inputMode="decimal"
                                placeholder="0,00"
                                className="pl-11"
                                disabled={isLoading}
                                name={field.name}
                                value={field.value}
                                onBlur={field.onBlur}
                                ref={field.ref}
                                onChange={event => {
                                  field.onChange(
                                    formatMoneyInput(event.target.value)
                                  );
                                }}
                              />
                            </FormControl>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="sr-only">Descrição</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            placeholder="Descrição"
                            disabled={isLoading}
                            maxLength={
                              MANUAL_TRANSACTION_MAX_DESCRIPTION_LENGTH
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="sr-only">Categoria</FormLabel>
                        <Select
                          value={field.value || undefined}
                          onValueChange={field.onChange}
                          disabled={
                            !isManualTransactionType(selectedType) || isLoading
                          }
                        >
                          <FormControl>
                            <SelectTrigger className="text-base md:text-sm [&>span]:flex [&>span]:items-center [&>span]:overflow-visible [&>span]:line-clamp-none">
                              <SelectValue
                                placeholder={
                                  isManualTransactionType(selectedType)
                                    ? "Selecione a categoria"
                                    : "Selecione o tipo primeiro"
                                }
                              />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent className="px-2 py-4 text-base md:text-sm">
                            {categoryOptions.map(category => (
                              <SelectItem
                                key={category}
                                value={category}
                                className="cursor-pointer rounded-xl py-3 text-base md:text-sm"
                              >
                                <span className="flex items-center gap-3">
                                  <CategoryIcon
                                    categoryName={category}
                                    type={categoryIconType}
                                    size="md"
                                    iconWeight="regular"
                                  />
                                  <span>{category}</span>
                                </span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </form>
              </Form>
            </div>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
