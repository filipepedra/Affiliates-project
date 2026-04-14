/**
 * Total basis points representing 100%.
 * 1 basis point (bps) = 0.01% = 1/10000
 * Used for precise percentage calculations in transaction splits.
 */
export const TOTAL_BASIS_POINTS = 10000;

type WeightedDistributionInput = {
  numerator: number;
  denominator: number;
  index: number;
};

export class TransactionSplitEligibilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransactionSplitEligibilityError";
  }
}

function distributeByLargestRemainder(
  totalUnits: number,
  inputs: WeightedDistributionInput[],
  invalidMessage: string
): number[] {
  if (!Number.isFinite(totalUnits) || totalUnits < 0) {
    throw new Error(invalidMessage);
  }

  if (!inputs.length) {
    throw new Error(invalidMessage);
  }

  const normalizedInputs = inputs.map(input => {
    if (
      !Number.isFinite(input.numerator) ||
      input.numerator <= 0 ||
      !Number.isFinite(input.denominator) ||
      input.denominator <= 0
    ) {
      throw new Error(invalidMessage);
    }
    return input;
  });

  const distributed = normalizedInputs.map(input => {
    const exactNumerator = totalUnits * input.numerator;
    const base = Math.floor(exactNumerator / input.denominator);
    const remainder = exactNumerator % input.denominator;
    return {
      index: input.index,
      base,
      remainder,
    };
  });

  let unitsLeft =
    totalUnits - distributed.reduce((sum, input) => sum + input.base, 0);

  distributed.sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder - a.remainder;
    }
    return a.index - b.index;
  });

  for (let i = 0; i < distributed.length && unitsLeft > 0; i += 1) {
    distributed[i]!.base += 1;
    unitsLeft -= 1;
  }

  return distributed.sort((a, b) => a.index - b.index).map(input => input.base);
}

function normalizeWeights(weights: number[]): number[] {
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

  return normalized;
}

/**
 * Converts weights to basis-point shares (TOTAL_BASIS_POINTS total).
 * Rounding: floors each exact share and distributes leftover basis points
 * by largest remainder, breaking ties by input order.
 * Edge cases: throws on empty, non-finite, zero, or negative weights.
 * Example: weights [1, 2] -> shares [3333, 6667].
 */
export function calculateShareBpsFromWeights(weights: number[]): number[] {
  const normalizedWeights = normalizeWeights(weights);
  const totalWeight = normalizedWeights.reduce(
    (sum, weight) => sum + weight,
    0
  );

  return distributeByLargestRemainder(
    TOTAL_BASIS_POINTS,
    normalizedWeights.map((weight, index) => ({
      numerator: weight,
      denominator: totalWeight,
      index,
    })),
    "Pesos inválidos"
  );
}

/**
 * Splits a total amount in cents across basis-point shares.
 * Rounding: floors each split and distributes leftover cents by largest
 * remainder, breaking ties by input order.
 * Edge cases: totalCents must be finite and >= 0; shareBps must be non-empty.
 * Example: totalCents 100 with shareBps [3333, 3333, 3334] -> [33, 33, 34].
 */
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

  return distributeByLargestRemainder(
    totalCents,
    shareBps.map((bps, index) => ({
      numerator: bps,
      denominator: TOTAL_BASIS_POINTS,
      index,
    })),
    "shareBps inválido"
  );
}

export function calculateShareAmountsFromWeights(
  totalCents: number,
  weights: number[]
): number[] {
  if (!Number.isFinite(totalCents) || totalCents < 0) {
    throw new Error("Valor inválido");
  }

  const normalizedWeights = normalizeWeights(weights);
  const totalWeight = normalizedWeights.reduce(
    (sum, weight) => sum + weight,
    0
  );

  return distributeByLargestRemainder(
    totalCents,
    normalizedWeights.map((weight, index) => ({
      numerator: weight,
      denominator: totalWeight,
      index,
    })),
    "Pesos inválidos"
  );
}

export function assertEligibleUnifiedTransaction(tx: {
  creditDebitType: string;
  isBillPayment: boolean;
  isInvestment: boolean;
}): void {
  if (tx.creditDebitType !== "DEBITO" && tx.creditDebitType !== "CREDITO") {
    throw new TransactionSplitEligibilityError(
      "Somente transações de débito ou crédito podem ser divididas"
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
