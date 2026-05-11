export type RepairBillPaymentArtifactsArgs = {
  apply: boolean;
  yes: boolean;
  user?: string;
  allItauUsers: boolean;
};

export type RepairBillPaymentCandidateSummaryInput = {
  userId: string;
  monthYear: string;
  sourceType: "account" | "credit_card";
  creditDebitType: "CREDITO" | "DEBITO";
  amountAbs: number;
};

export function parseRepairBillPaymentArtifactsArgs(
  argv: string[]
): RepairBillPaymentArtifactsArgs {
  const args: RepairBillPaymentArtifactsArgs = {
    apply: false,
    yes: false,
    allItauUsers: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const value = argv[index];
    if (value === "--apply") {
      args.apply = true;
    } else if (value === "--yes") {
      args.yes = true;
    } else if (value === "--all-itau-users") {
      args.allItauUsers = true;
    } else if (value === "--user") {
      args.user = argv[index + 1];
      index++;
    }
  }
  return args;
}

export function validateRepairBillPaymentArtifactsTarget(
  args: RepairBillPaymentArtifactsArgs
) {
  if (args.apply && !args.yes) {
    throw new Error(
      "Refusing to apply repair without --yes. Run dry-run first, then add --apply --yes."
    );
  }
  if (args.user && args.allItauUsers) {
    throw new Error(
      "Use either --user <email-or-user-id> or --all-itau-users, not both."
    );
  }
  if (!args.user && !args.allItauUsers) {
    throw new Error(
      "Missing target. Use --user <email-or-user-id> or --all-itau-users."
    );
  }
}

export function buildRepairBillPaymentGroupKey(
  candidate: RepairBillPaymentCandidateSummaryInput
) {
  return [
    candidate.userId,
    candidate.monthYear,
    candidate.sourceType,
    candidate.creditDebitType,
  ].join("|");
}

export function summarizeRepairBillPaymentCandidates(
  candidates: RepairBillPaymentCandidateSummaryInput[]
) {
  const groups = new Map<
    string,
    {
      userId: string;
      monthYear: string;
      sourceType: string;
      creditDebitType: string;
      count: number;
      totalAbsoluteAmount: number;
    }
  >();

  for (const candidate of candidates) {
    const key = buildRepairBillPaymentGroupKey(candidate);
    const existing = groups.get(key) ?? {
      userId: candidate.userId,
      monthYear: candidate.monthYear,
      sourceType: candidate.sourceType,
      creditDebitType: candidate.creditDebitType,
      count: 0,
      totalAbsoluteAmount: 0,
    };
    existing.count += 1;
    existing.totalAbsoluteAmount += Math.abs(candidate.amountAbs);
    groups.set(key, existing);
  }

  return Array.from(groups.values())
    .map(group => ({
      ...group,
      totalAbsoluteAmount: Number(group.totalAbsoluteAmount.toFixed(2)),
    }))
    .sort(
      (left, right) =>
        left.userId.localeCompare(right.userId) ||
        left.monthYear.localeCompare(right.monthYear) ||
        left.sourceType.localeCompare(right.sourceType) ||
        left.creditDebitType.localeCompare(right.creditDebitType)
    );
}

export function chunkRepairIds(ids: string[], chunkSize = 500) {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += chunkSize) {
    chunks.push(ids.slice(index, index + chunkSize));
  }
  return chunks;
}
