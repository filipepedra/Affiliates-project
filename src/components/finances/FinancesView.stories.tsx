import type { Meta, StoryObj } from "@storybook/nextjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo } from "react";
import type { FinancesViewHooks } from "@/components/finances/FinancesView";
import { FinancesView } from "@/components/finances/FinancesView";
import type { SerializedTransaction } from "@/lib/serializers/transaction";

type StoryAccount = {
  id: string;
  balance: { available: number };
  organization: { logo: string | null };
  bankName: { shortName: string; longName: string };
  branch: { code: string; number: string };
};

const sampleTransactions: SerializedTransaction[] = [
  {
    id: "transaction-1",
    accountId: "account-1",
    name: "Transferencia enviada",
    type: "PIX",
    paymentType: "PIX",
    amount: 200,
    currency: "BRL",
    brazilianAmount: undefined,
    originalAmount: undefined,
    originalCurrency: undefined,
    category: null,
    sourceType: "account",
    isManual: false,
    manualTransactionId: undefined,
    installment: null,
    creditDebitType: "DEBITO",
    dateTime: "2025-04-14T18:31:00Z",
    counterparty: undefined,
  },
  {
    id: "transaction-2",
    accountId: "account-1",
    name: "Transferencia recebida",
    type: "PIX",
    paymentType: "PIX",
    amount: 95.15,
    currency: "BRL",
    brazilianAmount: undefined,
    originalAmount: undefined,
    originalCurrency: undefined,
    category: null,
    sourceType: "account",
    isManual: false,
    manualTransactionId: undefined,
    installment: null,
    creditDebitType: "CREDITO",
    dateTime: "2025-04-12T14:10:00Z",
    counterparty: undefined,
  },
  {
    id: "transaction-3",
    accountId: "account-2",
    name: "Pagamento boleto",
    type: "BOLETO",
    paymentType: "BOLETO",
    amount: 53.9,
    currency: "BRL",
    brazilianAmount: undefined,
    originalAmount: undefined,
    originalCurrency: undefined,
    category: null,
    sourceType: "account",
    isManual: false,
    manualTransactionId: undefined,
    installment: null,
    creditDebitType: "DEBITO",
    dateTime: "2025-04-11T10:00:00Z",
    counterparty: undefined,
  },
];

const buildAccount = (
  id: string,
  shortName: string,
  longName: string,
  balance: number,
  logo: string | null = null
): StoryAccount => ({
  id,
  balance: { available: balance },
  organization: { logo },
  bankName: { shortName, longName },
  branch: { code: "0001", number: "123456" },
});

const baseAccounts = [
  buildAccount("account-1", "BSA", "Banco Safra", 1234.56),
  buildAccount(
    "account-2",
    "Nu",
    "Nubank",
    33.05,
    "https://seeklogo.com/images/N/nubank-logo-30C36B0F4E-seeklogo.com.png"
  ),
  buildAccount("account-3", "MP", "Mercado Pago", 0),
  buildAccount("account-4", "BB", "Banco do Brasil", 0),
  buildAccount("account-5", "PP", "PicPay", 0),
];

function buildHooks(accounts: StoryAccount[]): Partial<FinancesViewHooks> {
  return {
    useAccounts: () =>
      ({
        accounts,
        isLoadingAccounts: false,
        errorAccounts: null,
      }) as unknown as ReturnType<FinancesViewHooks["useAccounts"]>,
    useCreditCards: () =>
      ({
        creditCards: [],
        isLoadingCreditCards: false,
      }) as unknown as ReturnType<FinancesViewHooks["useCreditCards"]>,
    useUnifiedTransactions: () =>
      ({
        data: { monthlyTotals: [] },
        isLoading: false,
        isError: false,
      }) as unknown as ReturnType<FinancesViewHooks["useUnifiedTransactions"]>,
    useUnifiedTransactionsForMonth: () =>
      ({
        data: [],
      }) as unknown as ReturnType<
        FinancesViewHooks["useUnifiedTransactionsForMonth"]
      >,
    useAccountTransactions: () =>
      ({
        transactions: sampleTransactions,
        hasMore: false,
        isLoading: false,
        isFetchingNextPage: false,
        error: null,
        fetchNextPage: async () => undefined,
        refetch: async () => undefined,
      }) as unknown as ReturnType<FinancesViewHooks["useAccountTransactions"]>,
    useCategoryTransactions: () =>
      ({
        transactions: [],
        monthlyAverage: 0,
        monthTotal: 0,
        monthlyData: [],
      }) as unknown as ReturnType<FinancesViewHooks["useCategoryTransactions"]>,
    useUserSplits: () =>
      ({
        splits: [],
        splitsByTransactionId: {},
        isLoading: false,
        isError: false,
      }) as unknown as ReturnType<FinancesViewHooks["useUserSplits"]>,
    useInitialMonth: () =>
      [0, () => undefined] as unknown as ReturnType<
        FinancesViewHooks["useInitialMonth"]
      >,
  };
}

type FinancesViewStoryProps = {
  accountCount: number;
};

function FinancesViewStory({ accountCount }: FinancesViewStoryProps) {
  const accounts = baseAccounts.slice(0, accountCount);
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            staleTime: Number.POSITIVE_INFINITY,
          },
        },
      }),
    []
  );

  queryClient.setQueryData(["user"], {
    id: "storybook-user",
    monthStartDay: 1,
  });

  return (
    <QueryClientProvider client={queryClient}>
      <div className="min-h-screen bg-[#f8fafc] p-6">
        <div className="mx-auto max-w-[430px]">
          <FinancesView initialView="contas" hooks={buildHooks(accounts)} />
        </div>
      </div>
    </QueryClientProvider>
  );
}

const meta = {
  title: "Features/FinancesView/Contas",
  component: FinancesViewStory,
  parameters: {
    layout: "fullscreen",
    backgrounds: {
      default: "light",
    },
  },
  args: {
    accountCount: 2,
  },
} satisfies Meta<typeof FinancesViewStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneAccount: Story = {
  args: {
    accountCount: 1,
  },
};

export const TwoAccounts: Story = {
  args: {
    accountCount: 2,
  },
};

export const FiveAccounts: Story = {
  args: {
    accountCount: 5,
  },
};
