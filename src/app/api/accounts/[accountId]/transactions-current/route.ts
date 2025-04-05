import { accountsApi } from "@/open-finance/api";
import { updateTransactions } from "@/lib/transactions";

// Force dynamic route generation
export const dynamic = "force-dynamic";

// Update current transactions from Open Finance API
export async function POST(
  request: Request,
  context: { params: { accountId: string } },
) {
  return updateTransactions({
    accountId: context.params.accountId,
    getTransactionsFn: accountsApi.getTransactionsCurrent,
    errorMessage: "Error fetching current transactions",
    successMessage: "Current transactions updated successfully",
  });
}
