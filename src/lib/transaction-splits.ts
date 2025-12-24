/**
 * Total basis points representing 100%.
 * 1 basis point (bps) = 0.01% = 1/10000
 * Used for precise percentage calculations in transaction splits.
 */
export const TOTAL_BASIS_POINTS = 10000;

export class TransactionSplitEligibilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransactionSplitEligibilityError";
  }
}

export function calculateShareBpsFromWeights(weights: number[]): number[] {
  if (!weights.length) {
    throw new Error("Pesos inválidos");
  }

  const normalized = weights.map(weight => {
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error("Pesos inválidos");
    }
    return weight;
  });

  const totalWeight = normalized.reduce((sum, weight) => sum + weight, 0);
  if (totalWeight <= 0) {
    throw new Error("Pesos inválidos");
  }

  const shareBps = normalized.map(weight =>
    Math.floor((weight / totalWeight) * TOTAL_BASIS_POINTS)
  );
  const remainder = TOTAL_BASIS_POINTS - shareBps.reduce((sum, value) => sum + value, 0);
  shareBps[shareBps.length - 1] += remainder;
  return shareBps;
}

export function calculateShareAmounts(
  totalCents: number,
  shareBps: number[]
): number[] {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    throw new Error("Valor inválido");
  }

  if (!shareBps.length) {
    throw new Error("shareBps inválido");
  }

  const amounts = shareBps.map(bps =>
    Math.floor((totalCents * bps) / TOTAL_BASIS_POINTS)
  );
  const remainder = totalCents - amounts.reduce((sum, value) => sum + value, 0);
  amounts[amounts.length - 1] += remainder;
  return amounts;
}

export function assertEligibleUnifiedTransaction(tx: {
  creditDebitType: string;
  isInstallment: boolean;
  isBillPayment: boolean;
  isInvestment: boolean;
}): void {
  if (tx.creditDebitType !== "DEBITO") {
    throw new TransactionSplitEligibilityError(
      "Somente transações de débito podem ser divididas"
    );
  }

  if (tx.isInstallment) {
    throw new TransactionSplitEligibilityError(
      "Parcelados não podem ser divididos"
    );
  }

  if (tx.isBillPayment) {
    throw new TransactionSplitEligibilityError(
      "Pagamentos de fatura não podem ser divididos"
    );
  }

  if (tx.isInvestment) {
    throw new TransactionSplitEligibilityError(
      "Investimentos não podem ser divididos"
    );
  }
}

export function toCents(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("Valor inválido");
  }

  return Math.round(Math.abs(value) * 100);
}
