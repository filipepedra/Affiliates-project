import { Prisma, TransactionCreditDebitType } from "@prisma/client";
import { format, getDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import {
  serializeManualTransaction,
  type SerializedManualTransaction,
} from "@/lib/serializers/manual-transaction";
import {
  MANUAL_TRANSACTION_DEFAULT_LIMIT,
  type ManualTransactionCreateInput,
  type ManualTransactionPatchInput,
  type ManualTransactionType,
  normalizeManualTransactionCategory,
} from "@/lib/validations/manual-transactions";

export const MANUAL_TRANSACTION_SOURCE_TYPE = "manual";
const MANUAL_TRANSACTION_DB_CURSOR_SEPARATOR = "::";

type ManualTransactionRecord = Prisma.ManualTransactionGetPayload<
  Record<string, never>
>;
type ManualTransactionDbClient = Prisma.TransactionClient;

export class ManualTransactionInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManualTransactionInvariantError";
  }
}

export class ManualTransactionCursorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManualTransactionCursorError";
  }
}

export class ManualTransactionDeleteConflictError extends Error {
  public readonly publicMessage: string;

  constructor() {
    super(
      "Manual transaction cannot be deleted because it is linked to a split or settlement"
    );
    this.name = "ManualTransactionDeleteConflictError";
    this.publicMessage =
      "Não é possível excluir uma transação manual já usada em divisões ou pagamentos";
  }
}

export class ManualTransactionUpdateConflictError extends Error {
  public readonly publicMessage: string;

  constructor() {
    super(
      "Manual transaction cannot be updated because it is linked to a split or settlement"
    );
    this.name = "ManualTransactionUpdateConflictError";
    this.publicMessage =
      "Não é possível editar uma transação manual já usada em divisões ou pagamentos";
  }
}

function toAmountNumber(value: Prisma.Decimal | number) {
  return value instanceof Prisma.Decimal ? value.toNumber() : value;
}

function toCreditDebitType(type: ManualTransactionType) {
  return type === "expense"
    ? TransactionCreditDebitType.DEBITO
    : TransactionCreditDebitType.CREDITO;
}

function encodeCursor(record: { transactionDateTime: Date; id: string }) {
  return Buffer.from(
    `${record.transactionDateTime.toISOString()}${MANUAL_TRANSACTION_DB_CURSOR_SEPARATOR}${record.id}`,
    "utf8"
  ).toString("base64");
}

function decodeCursor(cursor: string) {
  try {
    const decoded = Buffer.from(cursor, "base64").toString("utf8");
    const [dateTimeRaw, id] = decoded.split(
      MANUAL_TRANSACTION_DB_CURSOR_SEPARATOR
    );
    if (!dateTimeRaw || !id) {
      return null;
    }

    const transactionDateTime = new Date(dateTimeRaw);
    if (Number.isNaN(transactionDateTime.getTime())) {
      return null;
    }

    return { transactionDateTime, id };
  } catch {
    return null;
  }
}

function toSerialized(
  record: ManualTransactionRecord
): SerializedManualTransaction {
  return serializeManualTransaction(record);
}

function buildUnifiedProjection(
  record: Pick<
    ManualTransactionRecord,
    | "id"
    | "userId"
    | "description"
    | "amount"
    | "currency"
    | "transactionDateTime"
    | "creditDebitType"
    | "category"
  >
): Prisma.UnifiedTransactionsUncheckedCreateInput {
  const amount = toAmountNumber(record.amount);

  return {
    sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
    transactionId: record.id,
    transactionName: record.description,
    brazilianAmount: amount,
    amount,
    currency: record.currency,
    transactionDate: record.transactionDateTime,
    transactionDateTime: record.transactionDateTime,
    creditDebitType: record.creditDebitType,
    transactionType: "MANUAL",
    paymentType: null,
    payeeMcc: null,
    chargeNumber: null,
    chargeIdentificator: null,
    otherCreditsType: null,
    feeType: null,
    isInstallment: false,
    userId: record.userId,
    accountId: null,
    monthYear: format(record.transactionDateTime, "yyyy-MM"),
    dayOfWeek: getDay(record.transactionDateTime) + 1,
    amountAbs: Math.abs(amount),
    bankName: null,
    sameHolder: false,
    partiePersonType: null,
    partieCnpjCpf: null,
    isBillPayment: false,
    isInvestment: false,
    category: record.category,
  };
}

function buildUnifiedProjectionUpdateData(
  record: Pick<
    ManualTransactionRecord,
    | "id"
    | "userId"
    | "description"
    | "amount"
    | "currency"
    | "transactionDateTime"
    | "creditDebitType"
    | "category"
  >
) {
  const { userId, sourceType, transactionId, ...projectionData } =
    buildUnifiedProjection(record);
  void userId;
  void sourceType;
  void transactionId;

  return projectionData;
}

function normalizeCreateInput(input: ManualTransactionCreateInput) {
  return {
    creditDebitType: toCreditDebitType(input.type),
    description: input.description.trim(),
    amount: input.amount,
    currency: "BRL",
    transactionDateTime: input.dateTime,
    category: normalizeManualTransactionCategory(input.type, input.category),
  };
}

function mergePatchInput(
  current: ManualTransactionRecord,
  input: ManualTransactionPatchInput
) {
  const type =
    input.type ??
    (current.creditDebitType === "DEBITO"
      ? ("expense" as const)
      : ("income" as const));
  const description = input.description ?? current.description;
  const amount = input.amount ?? toAmountNumber(current.amount);
  const transactionDateTime = input.dateTime ?? current.transactionDateTime;
  const category = input.category ?? current.category;

  return {
    creditDebitType: toCreditDebitType(type),
    description: description.trim(),
    amount,
    currency: "BRL",
    transactionDateTime,
    category: normalizeManualTransactionCategory(type, category),
  };
}

export async function createManualTransaction(params: {
  userId: string;
  input: ManualTransactionCreateInput;
}) {
  const created = await prisma.$transaction(async tx => {
    const { manualTransaction } = await createManualTransactionWithProjection({
      db: tx,
      userId: params.userId,
      input: params.input,
    });

    console.info("[manual-transaction] created", {
      userId: params.userId,
      manualTransactionId: manualTransaction.id,
      creditDebitType: manualTransaction.creditDebitType,
      category: manualTransaction.category,
      sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
    });

    return manualTransaction;
  });

  return toSerialized(created);
}

export async function createManualTransactionWithProjection(params: {
  db: ManualTransactionDbClient;
  userId: string;
  input: ManualTransactionCreateInput;
}) {
  const normalized = normalizeCreateInput(params.input);

  const manualTransaction = await params.db.manualTransaction.create({
    data: {
      userId: params.userId,
      ...normalized,
    },
  });

  const unifiedTransaction = await params.db.unifiedTransactions.create({
    data: buildUnifiedProjection(manualTransaction),
  });

  return { manualTransaction, unifiedTransaction };
}

export async function listManualTransactions(params: {
  userId: string;
  type?: ManualTransactionType;
  from?: Date;
  to?: Date;
  limit?: number;
  cursor?: string;
}) {
  const take = Math.min(
    Math.max(params.limit ?? MANUAL_TRANSACTION_DEFAULT_LIMIT, 1),
    100
  );
  const decodedCursor = params.cursor ? decodeCursor(params.cursor) : null;
  if (params.cursor && !decodedCursor) {
    throw new ManualTransactionCursorError("Cursor inválido");
  }

  const where: Prisma.ManualTransactionWhereInput = {
    userId: params.userId,
    deletedAt: null,
    ...(params.type
      ? {
          creditDebitType: toCreditDebitType(params.type),
        }
      : {}),
  };

  if (params.from || params.to) {
    where.transactionDateTime = {
      ...(params.from ? { gte: params.from } : {}),
      ...(params.to ? { lte: params.to } : {}),
    };
  }

  if (decodedCursor) {
    where.AND = [
      {
        OR: [
          {
            transactionDateTime: { lt: decodedCursor.transactionDateTime },
          },
          {
            transactionDateTime: decodedCursor.transactionDateTime,
            id: { lt: decodedCursor.id },
          },
        ],
      },
    ];
  }

  const records = await prisma.manualTransaction.findMany({
    where,
    orderBy: [{ transactionDateTime: "desc" }, { id: "desc" }],
    take: take + 1,
  });

  const hasNextPage = records.length > take;
  const page = hasNextPage ? records.slice(0, take) : records;
  const nextCursor = hasNextPage ? encodeCursor(page[page.length - 1]) : null;

  return {
    transactions: page.map(toSerialized),
    nextCursor,
  };
}

export async function getManualTransaction(params: {
  id: string;
  userId: string;
}) {
  const record = await prisma.manualTransaction.findFirst({
    where: {
      id: params.id,
      userId: params.userId,
      deletedAt: null,
    },
  });

  return record ? toSerialized(record) : null;
}

export async function updateManualTransaction(params: {
  id: string;
  userId: string;
  input: ManualTransactionPatchInput;
}) {
  const updated = await prisma.$transaction(async tx => {
    const current = await tx.manualTransaction.findFirst({
      where: {
        id: params.id,
        userId: params.userId,
        deletedAt: null,
      },
    });

    if (!current) {
      return null;
    }

    const projection = await tx.unifiedTransactions.findFirst({
      where: {
        userId: params.userId,
        sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
        transactionId: current.id,
      },
      select: { id: true },
    });

    if (!projection) {
      throw new ManualTransactionInvariantError(
        `Missing unified projection for manual transaction ${current.id}`
      );
    }

    const [linkedSplit, linkedSettlement] = await Promise.all([
      tx.transactionSplit.findFirst({
        where: { unifiedTransactionId: projection.id },
        select: { id: true },
      }),
      tx.splitSettlement.findFirst({
        where: { unifiedTransactionId: projection.id },
        select: { id: true },
      }),
    ]);

    if (linkedSplit || linkedSettlement) {
      throw new ManualTransactionUpdateConflictError();
    }

    const normalized = mergePatchInput(current, params.input);

    const manualTransaction = await tx.manualTransaction.update({
      where: { id: current.id },
      data: normalized,
    });

    try {
      await tx.unifiedTransactions.update({
        where: { id: projection.id },
        data: buildUnifiedProjectionUpdateData(manualTransaction),
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new ManualTransactionInvariantError(
          `Missing unified projection for manual transaction ${manualTransaction.id}`
        );
      }

      throw error;
    }

    console.info("[manual-transaction] updated", {
      userId: params.userId,
      manualTransactionId: manualTransaction.id,
      creditDebitType: manualTransaction.creditDebitType,
      category: manualTransaction.category,
      sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
    });

    return manualTransaction;
  });

  return updated ? toSerialized(updated) : null;
}

export async function deleteManualTransaction(params: {
  id: string;
  userId: string;
}) {
  return prisma.$transaction(async tx => {
    const current = await tx.manualTransaction.findFirst({
      where: {
        id: params.id,
        userId: params.userId,
        deletedAt: null,
      },
    });

    if (!current) {
      return null;
    }

    await tx.manualTransaction.update({
      where: { id: current.id },
      data: {
        deletedAt: new Date(),
      },
    });

    try {
      const projection = await tx.unifiedTransactions.findFirst({
        where: {
          userId: params.userId,
          sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
          transactionId: current.id,
        },
        select: { id: true },
      });

      if (!projection) {
        throw new ManualTransactionInvariantError(
          `Missing unified projection for manual transaction ${current.id}`
        );
      }

      await tx.unifiedTransactions.delete({
        where: { id: projection.id },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new ManualTransactionInvariantError(
          `Missing unified projection for manual transaction ${current.id}`
        );
      }

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ManualTransactionDeleteConflictError();
      }

      throw error;
    }

    console.info("[manual-transaction] deleted", {
      userId: params.userId,
      manualTransactionId: current.id,
      creditDebitType: current.creditDebitType,
      category: current.category,
      sourceType: MANUAL_TRANSACTION_SOURCE_TYPE,
    });

    return { id: current.id };
  });
}
