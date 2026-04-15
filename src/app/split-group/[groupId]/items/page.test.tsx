import "@testing-library/jest-dom";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import GroupExpensesPage from "./page";
import { shouldLoadMoreOnViewport } from "./viewport-pagination";
import type React from "react";
import type { SyncStatus, SyncStep } from "@/types/sync";

const createSplitMock = jest.fn().mockResolvedValue({});
const deleteSplitMock = jest.fn().mockResolvedValue({});
const deleteSettlementMock = jest.fn().mockResolvedValue({});
const leaveGroupMock = jest.fn().mockResolvedValue({});
const pushMock = jest.fn();
const replaceMock = jest.fn();
const toastMock = jest.fn();
const clipboardWriteTextMock = jest.fn().mockResolvedValue(undefined);
let mockSplits: Array<Record<string, unknown>> = [];
let mockHistoricalSplitsByRange: Record<
  string,
  Array<Record<string, unknown>>
> = {};
let mockHistoricalSettlementsByRange: Record<
  string,
  Array<Record<string, unknown>>
> = {};
let mockCurrentUser: { id: string } | null = { id: "user-1" };
let mockIsLoadingCurrentUser = false;
let mockGroupMembers: Array<Record<string, unknown>> = [];
let mockEligibleTransactionsByType: Record<
  string,
  Array<Record<string, unknown>>
> = {};
type LegacyBalanceEntry = {
  userId: string;
  name?: string;
  email?: string | null;
  imageUrl?: string | null;
  amountCents: number;
};

type MockTransfer = {
  payerUserId: string;
  payerName: string;
  payerImageUrl: string | null;
  recipientUserId: string;
  recipientName: string;
  recipientImageUrl: string | null;
  amountCents: number;
};

type MockBalances = {
  transfers: MockTransfer[];
  currentUserPayableTransfers: MockTransfer[];
  currentUserBalanceView: {
    youOweTotalCents: number;
    owedToYouTotalCents: number;
    youOwe: MockTransfer[];
    owedToYou: MockTransfer[];
    isSettledForCurrentUser: boolean;
  };
};

let mockBalances: MockBalances = {
  transfers: [],
  currentUserPayableTransfers: [],
  currentUserBalanceView: {
    youOweTotalCents: 0,
    owedToYouTotalCents: 0,
    youOwe: [],
    owedToYou: [],
    isSettledForCurrentUser: true,
  },
};
let mockIsLoadingBalances = false;
let mockBalancesError: Error | null = null;
let mockCheckpoint = {
  latestCheckpointAt: null as string | null,
  historicalSplitCount: 0,
  checkpoints: [] as Array<{
    checkpointAt: string;
    previousCheckpointAt: string | null;
  }>,
};
let mockHasMore = false;
let mockIsFetchingNextPage = false;
const mockFetchNextPage = jest.fn();

function buildHistoryRangeKey(
  historyEndAt?: string | null,
  historyStartAfter?: string | null
) {
  return `${historyEndAt ?? "none"}::${historyStartAfter ?? "none"}`;
}

function buildMockBalances({
  youOwe = [],
  owedToYou = [],
}: {
  youOwe?: LegacyBalanceEntry[];
  owedToYou?: LegacyBalanceEntry[];
}): MockBalances {
  const transfers = [
    ...youOwe.map(entry => ({
      payerUserId: "user-1",
      payerName: "Owner",
      payerImageUrl: null,
      recipientUserId: entry.userId,
      recipientName: entry.name ?? entry.email ?? "Membro",
      recipientImageUrl: entry.imageUrl ?? null,
      amountCents: entry.amountCents,
    })),
    ...owedToYou.map(entry => ({
      payerUserId: entry.userId,
      payerName: entry.name ?? entry.email ?? "Membro",
      payerImageUrl: entry.imageUrl ?? null,
      recipientUserId: "user-1",
      recipientName: "Owner",
      recipientImageUrl: null,
      amountCents: entry.amountCents,
    })),
  ];

  return {
    transfers,
    currentUserPayableTransfers: transfers.filter(
      transfer => transfer.payerUserId === "user-1"
    ),
    currentUserBalanceView: {
      youOweTotalCents: youOwe.reduce(
        (total, entry) => total + entry.amountCents,
        0
      ),
      owedToYouTotalCents: owedToYou.reduce(
        (total, entry) => total + entry.amountCents,
        0
      ),
      youOwe: transfers.filter(transfer => transfer.payerUserId === "user-1"),
      owedToYou: transfers.filter(
        transfer => transfer.recipientUserId === "user-1"
      ),
      isSettledForCurrentUser: youOwe.length === 0 && owedToYou.length === 0,
    },
  };
}

function buildMockSplit({
  id,
  unifiedTransactionId,
  transactionName,
  transactionDateTime,
}: {
  id: string;
  unifiedTransactionId: string;
  transactionName: string;
  transactionDateTime: string;
}) {
  return {
    id,
    groupId: "group-1",
    unifiedTransactionId,
    createdByUserId: "user-1",
    createdAt: new Date("2026-04-01T00:00:00.000Z"),
    voidedAt: null,
    group: { id: "group-1", name: "Grupo", icon: null },
    participants: [
      {
        id: `${id}-participant-1`,
        userId: "user-1",
        shareBps: 5000,
        shareAmountCents: 5000,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: `${id}-participant-2`,
        userId: "user-2",
        shareBps: 5000,
        shareAmountCents: 5000,
        user: { id: "user-2", name: "Member", email: "member@test.com" },
      },
    ],
    unifiedTransaction: {
      id: unifiedTransactionId,
      userId: "user-1",
      transactionName,
      amount: 10,
      brazilianAmount: null,
      currency: "BRL",
      transactionDateTime,
      creditDebitType: "DEBITO",
    },
  };
}
let mockIsLoadingCheckpoint = false;
let mockCheckpointError: Error | null = null;
let mockSettlements: Array<Record<string, unknown>> = [];
let mockEligibleSettlementPix: Array<Record<string, unknown>> = [];
let mockIsLoadingEligibleSettlementPix = false;
const refetchEligibleSettlementPixMock = jest.fn().mockResolvedValue({});
const createSettlementMock = jest.fn().mockResolvedValue({});
const generateSplitGroupPixCodeMock = jest.fn().mockResolvedValue({
  copyPasteCode: "000201DEFAULT",
  txid: "txid-default",
  recipientMemberId: "member-2",
  keyType: "cpf",
  amountCents: 1000,
});
let mockIsGeneratingSplitGroupPixCode = false;
const syncJobStartMock = jest.fn().mockResolvedValue("job-sync-1");
let mockSyncJobId: string | null = null;
let mockSyncJobStatus: SyncStatus | null = null;
let mockSyncJobStep: SyncStep | null = null;

jest.mock("next/navigation", () => ({
  useParams: () => ({ groupId: "group-1" }),
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => "/split-group/group-1/items",
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/hooks/use-group", () => ({
  useGroup: () => ({
    group: {
      id: "group-1",
      name: "Grupo Teste",
      icon: "GT",
      createdByUserId: "user-1",
      createdAt: new Date(),
      members: mockGroupMembers,
    },
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => ({
    user: mockCurrentUser,
    isLoading: mockIsLoadingCurrentUser,
  }),
}));

jest.mock("@/hooks/use-transaction-splits", () => ({
  useTransactionSplitsInfinite: (
    _groupId?: string,
    options?: {
      view?: "active" | "history";
      enabled?: boolean;
      historyEndAt?: string;
      historyStartAfter?: string;
    }
  ) => ({
    splits:
      options?.view === "history"
        ? (mockHistoricalSplitsByRange[
            buildHistoryRangeKey(
              options.historyEndAt,
              options.historyStartAfter
            )
          ] ?? [])
        : mockSplits,
    isLoading: false,
    hasMore: mockHasMore,
    isFetchingNextPage: mockIsFetchingNextPage,
    fetchNextPage: mockFetchNextPage,
    refetch: jest.fn(),
  }),
  useTransactionSplitIds: () => ({
    splitIds: new Set(
      mockSplits.map(split => split.unifiedTransactionId as string)
    ),
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-transaction-split-checkpoint", () => ({
  useTransactionSplitCheckpoint: () => ({
    checkpoint: mockCheckpoint,
    isLoading: mockIsLoadingCheckpoint,
    error: mockCheckpointError,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-eligible-unified-transactions", () => ({
  useEligibleUnifiedTransactions: (
    _days?: number,
    creditDebitType: "DEBITO" | "CREDITO" = "DEBITO"
  ) => ({
    transactions: mockEligibleTransactionsByType[creditDebitType] ?? [],
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-group-eligible-add-item-expense-transactions", () => ({
  useGroupEligibleAddItemExpenseTransactions: () => ({
    transactions: mockEligibleTransactionsByType.DEBITO ?? [],
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-transaction-split-balances", () => ({
  useTransactionSplitBalances: () => ({
    balances: mockBalances,
    isLoading: mockIsLoadingBalances,
    error: mockBalancesError,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-group-split-settlements", () => ({
  useGroupSplitSettlementsWithOptions: (
    _groupId?: string,
    options?: {
      view?: "active" | "history";
      historyEndAt?: string;
      historyStartAfter?: string;
    }
  ) => ({
    settlements:
      options?.view === "history"
        ? (mockHistoricalSettlementsByRange[
            buildHistoryRangeKey(
              options.historyEndAt,
              options.historyStartAfter
            )
          ] ?? [])
        : mockSettlements,
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
  useGroupSplitSettlements: () => ({
    settlements: mockSettlements,
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-checkpoint-history-feed", () => ({
  useCheckpointHistoryFeed: (
    _groupId?: string,
    options?: {
      historyEndAt: string;
      historyStartAfter?: string;
    }
  ) => ({
    splits:
      mockHistoricalSplitsByRange[
        buildHistoryRangeKey(options?.historyEndAt, options?.historyStartAfter)
      ] ?? [],
    settlements:
      mockHistoricalSettlementsByRange[
        buildHistoryRangeKey(options?.historyEndAt, options?.historyStartAfter)
      ] ?? [],
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-eligible-split-settlement-pix", () => ({
  useEligibleSplitSettlementPix: () => ({
    transactions: mockEligibleSettlementPix,
    isLoading: mockIsLoadingEligibleSettlementPix,
    error: null,
    refetch: refetchEligibleSettlementPixMock,
  }),
}));

jest.mock("@/contexts/sync-job-context", () => ({
  useSyncJobContext: () => ({
    jobId: mockSyncJobId,
    status: mockSyncJobStatus,
    progressPct: 0,
    step: mockSyncJobStep,
    message: null,
    categorizationPhase: null,
    error: null,
    isRunning:
      mockSyncJobStatus === "QUEUED" ||
      mockSyncJobStatus === "PENDING" ||
      mockSyncJobStatus === "RUNNING",
    isVisible: false,
    start: syncJobStartMock,
    bootstrap: jest.fn(),
  }),
}));

jest.mock("@/hooks/use-create-split-settlement", () => ({
  useCreateSplitSettlement: () => ({
    createSettlement: createSettlementMock,
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-generate-split-group-pix-code", () => ({
  useGenerateSplitGroupPixCode: () => ({
    generateSplitGroupPixCode: generateSplitGroupPixCodeMock,
    isLoading: mockIsGeneratingSplitGroupPixCode,
    error: null,
  }),
}));

jest.mock("@/hooks/use-create-transaction-split", () => ({
  useCreateTransactionSplit: () => ({
    createSplit: createSplitMock,
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-delete-transaction-split", () => ({
  useDeleteTransactionSplit: () => ({
    deleteSplit: deleteSplitMock,
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-delete-split-settlement", () => ({
  useDeleteSplitSettlement: () => ({
    deleteSettlement: deleteSettlementMock,
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-leave-group", () => ({
  useLeaveGroup: () => ({
    leaveGroup: leaveGroupMock,
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

jest.mock("@/lib/analytics", () => ({
  trackEvent: jest.fn(),
}));

jest.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: jest.fn() }),
}));

jest.mock("framer-motion", () => {
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    motion: new Proxy(
      {},
      {
        get:
          () =>
          (
            props: React.HTMLAttributes<HTMLDivElement> & {
              layout?: boolean;
              initial?: unknown;
              animate?: unknown;
              exit?: unknown;
              transition?: unknown;
              whileHover?: unknown;
              whileTap?: unknown;
            }
          ) => {
            const cleanedProps = { ...props } as Record<string, unknown>;
            delete cleanedProps.layout;
            delete cleanedProps.initial;
            delete cleanedProps.animate;
            delete cleanedProps.exit;
            delete cleanedProps.transition;
            delete cleanedProps.whileHover;
            delete cleanedProps.whileTap;
            return (
              <div
                {...(cleanedProps as React.HTMLAttributes<HTMLDivElement>)}
              />
            );
          },
      }
    ),
    useReducedMotion: () => true,
  };
});

jest.mock("@/components/ui/avatar", () => ({
  Avatar: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AvatarImage: ({
    src,
    alt,
  }: {
    src?: string | undefined;
    alt?: string | undefined;
  }) =>
    src ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt} />
    ) : null,
  AvatarFallback: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

jest.mock("@/components/ui/select", () => {
  const React = jest.requireActual<typeof import("react")>("react");

  const SelectContext = React.createContext<{
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
  }>({});

  function Select({
    children,
    value,
    onValueChange,
    disabled,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
  }) {
    return (
      <SelectContext.Provider value={{ value, onValueChange, disabled }}>
        <div>{children}</div>
      </SelectContext.Provider>
    );
  }

  function SelectTrigger({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
    const context = React.useContext(SelectContext);
    return (
      <button type="button" disabled={context.disabled} {...props}>
        {children}
      </button>
    );
  }

  function SelectValue({ placeholder }: { placeholder?: string }) {
    const context = React.useContext(SelectContext);
    return <span>{context.value || placeholder}</span>;
  }

  function SelectContent({ children }: { children: React.ReactNode }) {
    return <div>{children}</div>;
  }

  function SelectItem({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) {
    const context = React.useContext(SelectContext);
    return (
      <button
        type="button"
        onClick={() => context.onValueChange?.(value)}
        disabled={context.disabled}
      >
        {children}
      </button>
    );
  }

  return {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
  };
});

describe("GroupExpensesPage drawer flow", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: clipboardWriteTextMock,
      },
    });

    pushMock.mockClear();
    replaceMock.mockClear();
    leaveGroupMock.mockClear();
    toastMock.mockClear();
    mockSplits = [];
    mockHistoricalSplitsByRange = {};
    mockHistoricalSettlementsByRange = {};
    mockCurrentUser = { id: "user-1" };
    mockIsLoadingCurrentUser = false;
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member", email: "member@test.com" },
      },
    ];
    mockEligibleTransactionsByType = {
      DEBITO: [
        {
          id: "tx-1",
          name: "Compra no mercado",
          amount: 120.5,
          dateTime: new Date().toISOString(),
        },
      ],
      CREDITO: [
        {
          id: "tx-2",
          name: "Salário",
          amount: 3500,
          dateTime: new Date().toISOString(),
        },
      ],
    };
    mockBalances = buildMockBalances({
      youOwe: [],
      owedToYou: [],
    });
    mockIsLoadingBalances = false;
    mockBalancesError = null;
    mockCheckpoint = {
      latestCheckpointAt: null,
      historicalSplitCount: 0,
      checkpoints: [],
    };
    mockIsLoadingCheckpoint = false;
    mockCheckpointError = null;
    mockSettlements = [];
    mockEligibleSettlementPix = [];
    mockIsLoadingEligibleSettlementPix = false;
    mockHasMore = false;
    mockIsFetchingNextPage = false;
    mockFetchNextPage.mockClear();
    Object.defineProperty(globalThis, "IntersectionObserver", {
      configurable: true,
      value: class {
        observe() {}

        disconnect() {}

        unobserve() {}

        takeRecords() {
          return [];
        }
      },
    });
    refetchEligibleSettlementPixMock.mockClear();
    createSplitMock.mockClear();
    deleteSplitMock.mockClear();
    deleteSettlementMock.mockClear();
    createSettlementMock.mockClear();
    generateSplitGroupPixCodeMock.mockReset();
    generateSplitGroupPixCodeMock.mockResolvedValue({
      copyPasteCode: "000201DEFAULT",
      txid: "txid-default",
      recipientMemberId: "member-2",
      keyType: "cpf",
      amountCents: 1000,
    });
    clipboardWriteTextMock.mockReset();
    clipboardWriteTextMock.mockResolvedValue(undefined);
    mockIsGeneratingSplitGroupPixCode = false;
    syncJobStartMock.mockReset();
    syncJobStartMock.mockResolvedValue("job-sync-1");
    mockSyncJobId = null;
    mockSyncJobStatus = null;
    mockSyncJobStep = null;
  });

  it("opens the group actions drawer and navigates to monthly chart", () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByLabelText("Abrir ações do grupo"));

    expect(screen.getAllByText("Grupo Teste").length).toBeGreaterThan(0);
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getAllByText("50%").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("Gráfico mensal"));

    expect(pushMock).toHaveBeenCalledWith("/split-group/group-1/monthly-chart");
  });

  it("loads the next page when the sentinel intersects", async () => {
    const originalIntersectionObserver = globalThis.IntersectionObserver;
    let observerCallbackWasSet = false;
    let triggerIntersect = (
      _entries: IntersectionObserverEntry[],
      _observer: IntersectionObserver
    ) => {};
    const observeMock = jest.fn();
    const disconnectMock = jest.fn();

    class MockIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        observerCallbackWasSet = true;
        triggerIntersect = callback;
      }

      observe = observeMock;

      disconnect = disconnectMock;

      unobserve = jest.fn();

      takeRecords = jest.fn().mockReturnValue([]);
    }

    Object.defineProperty(globalThis, "IntersectionObserver", {
      configurable: true,
      value: MockIntersectionObserver,
    });

    try {
      mockSplits = [
        buildMockSplit({
          id: "split-intersection-1",
          unifiedTransactionId: "tx-intersection-1",
          transactionName: "Item com observer",
          transactionDateTime: "2026-04-02T12:00:00.000Z",
        }),
      ];
      mockHasMore = true;

      render(<GroupExpensesPage />);

      await waitFor(() => expect(observeMock).toHaveBeenCalledTimes(1));

      if (!observerCallbackWasSet) {
        throw new Error("Expected IntersectionObserver callback to be set");
      }

      triggerIntersect(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      );

      await waitFor(() => expect(mockFetchNextPage).toHaveBeenCalledTimes(1));
    } finally {
      Object.defineProperty(globalThis, "IntersectionObserver", {
        configurable: true,
        value: originalIntersectionObserver,
      });
    }
  });

  it("loads the next page on scroll when observer callback does not fire", async () => {
    const originalIntersectionObserver = globalThis.IntersectionObserver;
    const observeMock = jest.fn();
    const disconnectMock = jest.fn();

    class MockIntersectionObserver {
      constructor() {}

      observe = observeMock;

      disconnect = disconnectMock;

      unobserve = jest.fn();

      takeRecords = jest.fn().mockReturnValue([]);
    }

    Object.defineProperty(globalThis, "IntersectionObserver", {
      configurable: true,
      value: MockIntersectionObserver,
    });

    try {
      mockSplits = [
        buildMockSplit({
          id: "split-scroll-fallback-1",
          unifiedTransactionId: "tx-scroll-fallback-1",
          transactionName: "Item com fallback por scroll",
          transactionDateTime: "2026-04-02T12:00:00.000Z",
        }),
      ];
      mockHasMore = true;

      render(<GroupExpensesPage />);

      const loadMoreButton = await screen.findByRole("button", {
        name: "Carregar mais",
      });
      const sentinel = loadMoreButton.parentElement as HTMLDivElement;
      Object.defineProperty(sentinel, "getBoundingClientRect", {
        configurable: true,
        value: () =>
          ({
            top: window.innerHeight + 120,
            bottom: window.innerHeight + 200,
            left: 0,
            right: 100,
            width: 100,
            height: 80,
            x: 0,
            y: window.innerHeight + 120,
            toJSON: () => "",
          }) as DOMRect,
      });

      fireEvent.scroll(window);

      await waitFor(() => expect(mockFetchNextPage).toHaveBeenCalledTimes(1));
      expect(observeMock).toHaveBeenCalledTimes(1);
      expect(disconnectMock).toHaveBeenCalledTimes(0);
    } finally {
      Object.defineProperty(globalThis, "IntersectionObserver", {
        configurable: true,
        value: originalIntersectionObserver,
      });
    }
  });

  it("loads the next page when the fallback button is already visible on mount", async () => {
    const originalIntersectionObserver = globalThis.IntersectionObserver;
    const observeMock = jest.fn();

    class MockIntersectionObserver {
      constructor() {}

      observe = observeMock;

      disconnect = jest.fn();

      unobserve = jest.fn();

      takeRecords = jest.fn().mockReturnValue([]);
    }

    Object.defineProperty(globalThis, "IntersectionObserver", {
      configurable: true,
      value: MockIntersectionObserver,
    });

    try {
      mockSplits = [
        buildMockSplit({
          id: "split-visible-fallback-1",
          unifiedTransactionId: "tx-visible-fallback-1",
          transactionName: "Item com fallback visivel",
          transactionDateTime: "2026-04-02T12:00:00.000Z",
        }),
      ];
      mockHasMore = true;

      render(<GroupExpensesPage />);

      const loadMoreButton = await screen.findByRole("button", {
        name: "Carregar mais",
      });
      const sentinel = loadMoreButton.parentElement as HTMLDivElement;
      Object.defineProperty(sentinel, "getBoundingClientRect", {
        configurable: true,
        value: () =>
          ({
            top: window.innerHeight - 40,
            bottom: window.innerHeight + 40,
            left: 0,
            right: 100,
            width: 100,
            height: 80,
            x: 0,
            y: window.innerHeight - 40,
            toJSON: () => "",
          }) as DOMRect,
      });

      await waitFor(() => expect(mockFetchNextPage).toHaveBeenCalledTimes(1));
      expect(observeMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "IntersectionObserver", {
        configurable: true,
        value: originalIntersectionObserver,
      });
    }
  });

  it("does not load more when the sentinel is above the viewport", () => {
    const target = document.createElement("div");
    Object.defineProperty(target, "getBoundingClientRect", {
      configurable: true,
      value: () =>
        ({
          top: -320,
          bottom: -240,
          left: 0,
          right: 100,
          width: 100,
          height: 80,
          x: 0,
          y: -320,
          toJSON: () => "",
        }) as DOMRect,
    });

    expect(
      shouldLoadMoreOnViewport({
        target,
        root: null,
        rootMarginPx: 250,
      })
    ).toBe(false);
  });

  it("renders a clickable carregar mais fallback when more pages are available", async () => {
    mockSplits = [
      buildMockSplit({
        id: "split-button-1",
        unifiedTransactionId: "tx-button-1",
        transactionName: "Item com botão",
        transactionDateTime: "2026-04-03T12:00:00.000Z",
      }),
    ];
    mockHasMore = true;

    render(<GroupExpensesPage />);

    const loadMoreButton = await screen.findByRole("button", {
      name: "Carregar mais",
    });
    expect(loadMoreButton).toBeEnabled();
    const sentinel = loadMoreButton.parentElement as HTMLDivElement;
    Object.defineProperty(sentinel, "getBoundingClientRect", {
      configurable: true,
      value: () =>
        ({
          top: window.innerHeight + 800,
          bottom: window.innerHeight + 880,
          left: 0,
          right: 100,
          width: 100,
          height: 80,
          x: 0,
          y: window.innerHeight + 800,
          toJSON: () => "",
        }) as DOMRect,
    });
    mockFetchNextPage.mockClear();

    fireEvent.click(loadMoreButton);

    expect(mockFetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("shows loading state on the carregar mais fallback while fetching", async () => {
    mockSplits = [
      buildMockSplit({
        id: "split-loading-1",
        unifiedTransactionId: "tx-loading-1",
        transactionName: "Item carregando",
        transactionDateTime: "2026-04-04T12:00:00.000Z",
      }),
    ];
    mockHasMore = true;
    mockIsFetchingNextPage = true;

    render(<GroupExpensesPage />);

    const loadMoreButton = await screen.findByRole("button", {
      name: /Carregando mais/,
    });
    expect(loadMoreButton).toBeDisabled();
    expect(screen.getByText("Carregando mais")).toBeInTheDocument();
    expect(screen.getByLabelText("Carregando mais itens")).toBeInTheDocument();
  });

  it("keeps leave confirmation inside the drawer for non-owner members", async () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member", email: "member@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByLabelText("Abrir ações do grupo"));
    fireEvent.click(screen.getByText("Sair do grupo"));

    expect(
      screen.getByText(/Tem certeza que deseja sair\?/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Sair"));

    await waitFor(() =>
      expect(leaveGroupMock).toHaveBeenCalledWith({
        groupId: "group-1",
        userId: "user-1",
        nextOwnerUserId: undefined,
      })
    );
  });

  it("asks owner to select a new owner before leaving", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByLabelText("Abrir ações do grupo"));
    fireEvent.click(screen.getByText("Sair do grupo"));

    expect(
      screen.getByText(/Tem certeza que deseja sair\?/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Sair"));

    expect(screen.getByText("Defina o dono do grupo")).toBeInTheDocument();
    expect(screen.getByText("Confirmar")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    expect(screen.getByText("Confirmar")).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    expect(screen.getByText("Confirmar")).toBeDisabled();

    fireEvent.click(screen.getByText("Voltar"));
    expect(
      screen.getByText(/Tem certeza que deseja sair\?/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Sair"));
    expect(screen.getByText("Defina o dono do grupo")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(leaveGroupMock).toHaveBeenCalledWith({
        groupId: "group-1",
        userId: "user-1",
        nextOwnerUserId: "user-2",
      })
    );
    expect(replaceMock).toHaveBeenCalledWith("/split-group?leaveSuccess=1");
  });

  it("allows owner leave directly when no replacement member exists", async () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByLabelText("Abrir ações do grupo"));
    fireEvent.click(screen.getByText("Sair do grupo"));

    expect(
      screen.queryByText("Defina o dono do grupo")
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Sair"));

    await waitFor(() =>
      expect(leaveGroupMock).toHaveBeenCalledWith({
        groupId: "group-1",
        userId: "user-1",
        nextOwnerUserId: undefined,
      })
    );
    expect(replaceMock).toHaveBeenCalledWith("/split-group?leaveSuccess=1");
  });

  it("shows an error toast and keeps the user on page when leave fails", async () => {
    leaveGroupMock.mockRejectedValueOnce(new Error("Falha na saída"));

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByLabelText("Abrir ações do grupo"));
    fireEvent.click(screen.getByText("Sair do grupo"));
    fireEvent.click(screen.getByText("Sair"));
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(leaveGroupMock).toHaveBeenCalledWith({
        groupId: "group-1",
        userId: "user-1",
        nextOwnerUserId: "user-2",
      })
    );

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não foi possível sair do grupo",
          description: "Falha na saída",
          variant: "destructive",
        })
      )
    );
    expect(replaceMock).not.toHaveBeenCalledWith("/split-group?leaveSuccess=1");
  });

  it("opens the drawer and submits selected transactions", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    expect(screen.getByText("Adicionar item")).toBeInTheDocument();
    expect(screen.getByText("Adicionar")).toBeInTheDocument();
    expect(screen.getByTestId("drawer-sticky-action")).toHaveTextContent(
      "Adicionar"
    );

    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));
    expect(screen.getByText("Defina como dividir")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Confirmar" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalled());
    const firstCall = createSplitMock.mock.calls[0]?.[0];
    expect(firstCall.participants).toEqual([
      { userId: "user-1", shareBps: 5000 },
      { userId: "user-2", shareBps: 5000 },
    ]);
    await waitFor(() =>
      expect(screen.getByText("Item adicionado")).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        screen.getByText("O item foi adicionado com sucesso.")
      ).toBeInTheDocument()
    );
  });

  function openManualAddItemMode() {
    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByLabelText("Adicionar transação manual"));
  }

  function fillValidManualExpense(overrides?: {
    amount?: string;
    date?: string;
    description?: string;
    category?: string;
  }) {
    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: overrides?.amount ?? "10.50" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: overrides?.date ?? "2025-04-01" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: overrides?.description ?? "Almoço manual" },
    });
    fireEvent.click(
      screen.getAllByText(overrides?.category ?? "Compras").at(-1)!
    );
  }

  async function proceedManualToSplitDefinition() {
    fireEvent.click(screen.getByText("Continuar"));

    if (
      await screen.findByText(/Defina como dividir|Desfazer acerto de contas/)
    ) {
      if (screen.queryByText("Desfazer acerto de contas")) {
        fireEvent.click(screen.getByText("Continuar"));
      }
    }

    expect(await screen.findByText("Defina como dividir")).toBeInTheDocument();
  }

  it("shows manual mode and validates required fields inline", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();

    expect(screen.getByText("Continuar")).toBeInTheDocument();
    expect(
      screen.getByLabelText("Voltar para lista de transações")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Continuar"));

    expect(await screen.findByText("Valor é obrigatório")).toBeInTheDocument();
    expect(screen.getByText("Descrição é obrigatória")).toBeInTheDocument();
    expect(screen.getByText("Categoria é obrigatória")).toBeInTheDocument();
    expect(createSplitMock).not.toHaveBeenCalled();
  });

  it("keeps manual draft while switching between drawer modes", () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense({ description: "Rascunho preservado" });

    fireEvent.click(screen.getByLabelText("Voltar para lista de transações"));
    expect(screen.getByText("Compra no mercado")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Adicionar transação manual"));
    expect(screen.getByLabelText("Descrição")).toHaveValue(
      "Rascunho preservado"
    );
    expect(screen.getByLabelText("Valor")).toHaveValue("10,50");
  });

  it("resets drawer mode to existing after closing and reopening", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    expect(screen.getByLabelText("Descrição")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(
      () =>
        expect(screen.queryByLabelText("Descrição")).not.toBeInTheDocument(),
      { timeout: 1500 }
    );

    fireEvent.click(screen.getByText("+ Adicionar item"));
    expect(screen.queryByLabelText("Descrição")).not.toBeInTheDocument();
    expect(screen.getByText("Compra no mercado")).toBeInTheDocument();
  });

  it("does not create a manual split before the final confirmation", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense();
    await proceedManualToSplitDefinition();
    expect(createSplitMock).not.toHaveBeenCalled();
  });

  it("submits a manual debit split with one non-payer participant at 100%", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense({ description: "Despesa manual 100%" });
    await proceedManualToSplitDefinition();

    fireEvent.click(screen.getByLabelText("Ativar Owner"));

    const confirmButton = screen.getByRole("button", { name: "Confirmar" });
    expect(confirmButton).toBeEnabled();

    fireEvent.click(confirmButton);

    await waitFor(() => expect(createSplitMock).toHaveBeenCalledTimes(1));
    expect(createSplitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "manual",
        groupId: "group-1",
        participants: [{ userId: "user-2", shareBps: 10000 }],
      })
    );
  });

  it("preserves manual values when going back from split definition", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense({ description: "Volta preservada" });
    await proceedManualToSplitDefinition();

    fireEvent.click(screen.getByText("Voltar"));

    expect(screen.getByLabelText("Descrição")).toHaveValue("Volta preservada");
    expect(screen.getByLabelText("Valor")).toHaveValue("10,50");
  });

  it("submits a manual transaction payload only on final split confirmation", async () => {
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense({ description: "Despesa para dividir" });
    await proceedManualToSplitDefinition();
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalledTimes(1));
    expect(createSplitMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "manual",
        groupId: "group-1",
        manualTransaction: expect.objectContaining({
          type: "expense",
          amount: 10.5,
          description: "Despesa para dividir",
          category: "Compras",
          dateTime: expect.any(String),
        }),
        participants: [
          { userId: "user-1", shareBps: 5000 },
          { userId: "user-2", shareBps: 5000 },
        ],
      })
    );
  });

  it("routes historical manual dates through rollback confirmation", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2025-04-10T00:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2025-04-10T00:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    render(<GroupExpensesPage />);

    openManualAddItemMode();
    fillValidManualExpense({ date: "2025-04-01" });
    await waitFor(() =>
      expect(screen.getByLabelText("Data")).toHaveValue("2025-04-01")
    );
    fireEvent.click(screen.getByText("Continuar"));

    await waitFor(() =>
      expect(screen.getByText("Desfazer acerto de contas")).toBeInTheDocument()
    );
    expect(createSplitMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Voltar"));
    expect(screen.getByLabelText("Descrição")).toHaveValue("Almoço manual");
  });

  it("shows plural success copy after adding more than one item", async () => {
    mockEligibleTransactionsByType = {
      ...mockEligibleTransactionsByType,
      DEBITO: [
        {
          id: "tx-1",
          name: "Compra no mercado",
          amount: 120.5,
          dateTime: new Date().toISOString(),
        },
        {
          id: "tx-3",
          name: "Farmácia",
          amount: 80,
          dateTime: new Date().toISOString(),
        },
      ],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Farmácia"));
    fireEvent.click(screen.getByText("Adicionar"));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByText("Itens adicionados")).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        screen.getByText("Os itens foram adicionados com sucesso.")
      ).toBeInTheDocument()
    );
  });

  it("replaces remove modal with drawer and shows success state after removing", async () => {
    mockSplits = [
      {
        id: "split-remove-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-remove-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-remove-1",
            userId: "user-1",
            shareBps: 5000,
            shareAmountCents: 1513,
            user: { id: "user-1", name: "Owner", email: "owner@test.com" },
          },
          {
            id: "participant-remove-2",
            userId: "user-2",
            shareBps: 5000,
            shareAmountCents: 1512,
            user: { id: "user-2", name: "Member", email: "member@test.com" },
          },
        ],
        unifiedTransaction: {
          id: "tx-remove-1",
          userId: "user-1",
          transactionName: "Gasto para remover",
          amount: 30.25,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Gasto para remover"));
    expect(screen.getByText("Remover item")).toBeInTheDocument();
    expect(
      screen.getByText("Tem certeza que deseja remover este item?")
    ).toBeInTheDocument();
    expect(screen.getByTestId("drawer-sticky-footer")).toBeInTheDocument();
    expect(screen.getByText("Remover")).toBeInTheDocument();
    expect(screen.getByText("Cancelar")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Remover"));

    await waitFor(() =>
      expect(deleteSplitMock).toHaveBeenCalledWith("split-remove-1")
    );
    await waitFor(() =>
      expect(screen.getByText("Item removido")).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        screen.getByText("O item foi removido com sucesso.")
      ).toBeInTheDocument()
    );
  });

  it("reuses remove drawer for settlement and shows payment-specific copy", async () => {
    mockSettlements = [
      {
        id: "settlement-remove-1",
        groupId: "group-1",
        unifiedTransactionId: "settlement-tx-remove-1",
        transactionDateTime: new Date().toISOString(),
        payerName: "Owner",
        recipientName: "Ana",
        transactionName: "PIX para Ana",
        amount: 80,
        amountCents: 8000,
        ignoredAmountCents: 0,
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("PIX para Ana"));
    expect(screen.getByText("Remover pagamento")).toBeInTheDocument();
    expect(
      screen.getByText("Tem certeza que deseja remover este pagamento?")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Remover"));

    await waitFor(() =>
      expect(deleteSettlementMock).toHaveBeenCalledWith("settlement-remove-1")
    );
    await waitFor(() =>
      expect(screen.getByText("Pagamento removido")).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        screen.getByText("O pagamento foi removido com sucesso.")
      ).toBeInTheDocument()
    );
  });

  it("keeps remove item drawer open and shows destructive toast when delete fails", async () => {
    deleteSplitMock.mockRejectedValueOnce(new Error("Falha ao desfazer split"));
    mockSplits = [
      {
        id: "split-remove-error-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-remove-error-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [],
        unifiedTransaction: {
          id: "tx-remove-error-1",
          userId: "user-1",
          transactionName: "Gasto com erro",
          amount: 40,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Gasto com erro"));
    fireEvent.click(screen.getByText("Remover"));

    await waitFor(() =>
      expect(deleteSplitMock).toHaveBeenCalledWith("split-remove-error-1")
    );
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não foi possível desfazer",
          description: "Falha ao desfazer split",
          variant: "destructive",
        })
      )
    );
    expect(screen.getByText("Remover item")).toBeInTheDocument();
    expect(screen.queryByText("Item removido")).not.toBeInTheDocument();
  });

  it("keeps remove settlement drawer open and shows destructive toast when delete fails", async () => {
    deleteSettlementMock.mockRejectedValueOnce(
      new Error("Falha ao remover pagamento")
    );
    mockSettlements = [
      {
        id: "settlement-remove-error-1",
        groupId: "group-1",
        unifiedTransactionId: "settlement-tx-remove-error-1",
        transactionDateTime: new Date().toISOString(),
        payerName: "Owner",
        recipientName: "Ana",
        transactionName: "PIX com erro",
        amount: 80,
        amountCents: 8000,
        ignoredAmountCents: 0,
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("PIX com erro"));
    fireEvent.click(screen.getByText("Remover"));

    await waitFor(() =>
      expect(deleteSettlementMock).toHaveBeenCalledWith(
        "settlement-remove-error-1"
      )
    );
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não foi possível remover",
          description: "Falha ao remover pagamento",
          variant: "destructive",
        })
      )
    );
    expect(screen.getByText("Remover pagamento")).toBeInTheDocument();
    expect(screen.queryByText("Pagamento removido")).not.toBeInTheDocument();
  });

  it("keeps remove item flow in two steps when transaction is before checkpoint", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockSplits = [
      {
        id: "split-history-remove-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-history-remove-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-history-remove-1",
            userId: "user-1",
            shareBps: 5000,
            shareAmountCents: 1000,
            user: { id: "user-1", name: "Owner", email: "owner@test.com" },
          },
          {
            id: "participant-history-remove-2",
            userId: "user-2",
            shareBps: 5000,
            shareAmountCents: 1000,
            user: { id: "user-2", name: "Member", email: "member@test.com" },
          },
        ],
        unifiedTransaction: {
          id: "tx-history-remove-1",
          userId: "user-1",
          transactionName: "Item histórico para remover",
          amount: 20,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: "2026-03-18T09:00:00.000Z",
          creditDebitType: "DEBITO",
        },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Item histórico para remover"));

    expect(screen.getByText("Remover item")).toBeInTheDocument();
    expect(
      screen.getByText("Tem certeza que deseja remover este item?")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));
    expect(deleteSplitMock).not.toHaveBeenCalled();
    expect(screen.getByText("Desfazer acerto de contas")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Você selecionou um item anterior a um ponto de contas acertadas. Por causa disso, os pontos afetados serão desfeitos. Deseja continuar?"
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));

    await waitFor(() =>
      expect(deleteSplitMock).toHaveBeenCalledWith("split-history-remove-1")
    );
  });

  it("keeps remove payment flow in two steps when payment is before checkpoint", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockSettlements = [
      {
        id: "settlement-history-remove-1",
        groupId: "group-1",
        unifiedTransactionId: "settlement-tx-history-remove-1",
        transactionDateTime: "2026-03-18T09:00:00.000Z",
        payerName: "Owner",
        recipientName: "Ana",
        transactionName: "PIX histórico para Ana",
        amount: 80,
        amountCents: 8000,
        ignoredAmountCents: 0,
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("PIX histórico para Ana"));

    expect(screen.getByText("Remover pagamento")).toBeInTheDocument();
    expect(
      screen.getByText("Tem certeza que deseja remover este pagamento?")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));
    expect(deleteSettlementMock).not.toHaveBeenCalled();
    expect(screen.getByText("Desfazer acerto de contas")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Você selecionou um pagamento anterior a um ponto de contas acertadas. Por causa disso, os pontos afetados serão desfeitos. Deseja continuar?"
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));

    await waitFor(() =>
      expect(deleteSettlementMock).toHaveBeenCalledWith(
        "settlement-history-remove-1"
      )
    );
  });

  it("allows removing a split from checkpoint history section", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockHistoricalSplitsByRange = {
      [buildHistoryRangeKey("2026-03-20T12:00:00.000Z", null)]: [
        {
          id: "split-checkpoint-remove-1",
          groupId: "group-1",
          unifiedTransactionId: "tx-checkpoint-remove-1",
          createdByUserId: "user-1",
          createdAt: new Date(),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [
            {
              id: "participant-checkpoint-remove-1",
              userId: "user-1",
              shareBps: 5000,
              shareAmountCents: 1000,
              user: { id: "user-1", name: "Owner", email: "owner@test.com" },
            },
            {
              id: "participant-checkpoint-remove-2",
              userId: "user-2",
              shareBps: 5000,
              shareAmountCents: 1000,
              user: { id: "user-2", name: "Member", email: "member@test.com" },
            },
          ],
          unifiedTransaction: {
            id: "tx-checkpoint-remove-1",
            userId: "user-1",
            transactionName: "Item histórico do checkpoint",
            amount: 20,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: "2026-03-18T09:00:00.000Z",
            creditDebitType: "DEBITO",
          },
        },
      ],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);
    await waitFor(() =>
      expect(
        screen.getByText("Item histórico do checkpoint")
      ).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("Item histórico do checkpoint"));
    expect(screen.getByText("Remover item")).toBeInTheDocument();
    expect(
      screen.getByText("Tem certeza que deseja remover este item?")
    ).toBeInTheDocument();
  });

  it("allows removing a settlement from checkpoint history section", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockHistoricalSettlementsByRange = {
      [buildHistoryRangeKey("2026-03-20T12:00:00.000Z", null)]: [
        {
          id: "settlement-checkpoint-remove-1",
          groupId: "group-1",
          unifiedTransactionId: "settlement-tx-checkpoint-remove-1",
          transactionDateTime: "2026-03-18T09:00:00.000Z",
          payerName: "Owner",
          recipientName: "Ana",
          transactionName: "PIX histórico do checkpoint",
          amount: 80,
          amountCents: 8000,
          ignoredAmountCents: 0,
        },
      ],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);
    await waitFor(() =>
      expect(
        screen.getByText("PIX histórico do checkpoint")
      ).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("PIX histórico do checkpoint"));
    expect(screen.getByText("Remover pagamento")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Continuar"));
    expect(deleteSettlementMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Continuar"));

    await waitFor(() =>
      expect(deleteSettlementMock).toHaveBeenCalledWith(
        "settlement-checkpoint-remove-1"
      )
    );
  });

  it("shows historical add-item transactions behind checkpoint divider and reveal CTA", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockEligibleTransactionsByType = {
      DEBITO: [
        {
          id: "tx-current",
          name: "Compra recente",
          amount: 120.5,
          dateTime: "2026-03-21T09:00:00.000Z",
        },
        {
          id: "tx-historical",
          name: "Compra histórica",
          amount: 90,
          dateTime: "2026-03-18T09:00:00.000Z",
        },
      ],
      CREDITO: [],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));

    expect(screen.getByText("Compra recente")).toBeInTheDocument();
    expect(screen.queryByText("Compra histórica")).not.toBeInTheDocument();
    expect(
      screen.getAllByText("Mostrar todos os itens").length
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);
    await waitFor(() =>
      expect(screen.getByText("Compra histórica")).toBeInTheDocument()
    );
  });

  it("moves add-item drawer to in-drawer historical confirmation before split setup", async () => {
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockEligibleTransactionsByType = {
      DEBITO: [
        {
          id: "tx-current",
          name: "Compra recente",
          amount: 120.5,
          dateTime: "2026-03-21T09:00:00.000Z",
        },
        {
          id: "tx-historical",
          name: "Compra histórica",
          amount: 90,
          dateTime: "2026-03-18T09:00:00.000Z",
        },
      ],
      CREDITO: [],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);
    await waitFor(() =>
      expect(screen.getByText("Compra histórica")).toBeInTheDocument()
    );
    fireEvent.click(screen.getByText("Compra histórica"));
    fireEvent.click(screen.getByText("Adicionar"));

    expect(screen.getByText("Desfazer acerto de contas")).toBeInTheDocument();
    expect(screen.getByText("Voltar")).toBeInTheDocument();
    expect(screen.getByText("Continuar")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));
    expect(screen.getByText("Defina como dividir")).toBeInTheDocument();
  });

  it("reveals add-item historical checkpoints in cascade (latest first)", async () => {
    const newestCheckpointAt = "2026-03-20T12:00:00.000Z";
    const olderCheckpointAt = "2026-03-10T12:00:00.000Z";
    mockCheckpoint = {
      latestCheckpointAt: newestCheckpointAt,
      historicalSplitCount: 2,
      checkpoints: [
        {
          checkpointAt: newestCheckpointAt,
          previousCheckpointAt: olderCheckpointAt,
        },
        {
          checkpointAt: olderCheckpointAt,
          previousCheckpointAt: null,
        },
      ],
    };
    mockEligibleTransactionsByType = {
      DEBITO: [
        {
          id: "tx-current",
          name: "Compra recente",
          amount: 120.5,
          dateTime: "2026-03-21T09:00:00.000Z",
        },
        {
          id: "tx-historical-newest",
          name: "Compra checkpoint recente",
          amount: 90,
          dateTime: "2026-03-18T09:00:00.000Z",
        },
        {
          id: "tx-historical-older",
          name: "Compra checkpoint antigo",
          amount: 80,
          dateTime: "2026-03-08T09:00:00.000Z",
        },
      ],
      CREDITO: [],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));

    expect(
      screen.queryByText("Compra checkpoint recente")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Compra checkpoint antigo")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);

    await waitFor(() => {
      expect(screen.getByText("Compra checkpoint recente")).toBeInTheDocument();
    });

    expect(
      screen.queryByText("Compra checkpoint antigo")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);

    await waitFor(() => {
      expect(screen.getByText("Compra checkpoint antigo")).toBeInTheDocument();
    });
  });

  it("allows editing shares and auto-balances for two members", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    const getOwnerInput = () =>
      screen.getByLabelText("Percentual de Owner") as HTMLInputElement;
    const getMemberInput = () =>
      screen.getByLabelText("Percentual de Member") as HTMLInputElement;

    expect(getOwnerInput()).toHaveValue("50");
    expect(getMemberInput()).toHaveValue("50");

    fireEvent.change(getOwnerInput(), { target: { value: "70" } });
    fireEvent.blur(getOwnerInput());

    await waitFor(() => expect(getOwnerInput()).toHaveValue("70"));
    expect(getMemberInput()).toHaveValue("30");
  });

  it("switches the drawer list between gastos and receitas", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));

    expect(screen.getByText("Compra no mercado")).toBeInTheDocument();
    expect(screen.queryByText("Salário")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Receitas" }));

    await waitFor(() =>
      expect(screen.getByText("Salário")).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(screen.queryByText("Compra no mercado")).not.toBeInTheDocument()
    );
  });

  it("submits a selected credit transaction from the receitas drawer", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByRole("tab", { name: "Receitas" }));

    await waitFor(() =>
      expect(screen.getByText("Salário")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("Salário"));
    fireEvent.click(screen.getByText("Adicionar"));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalled());
    const firstCall = createSplitMock.mock.calls[0]?.[0];
    expect(firstCall.unifiedTransactionId).toBe("tx-2");
  });

  it("allows a debit split with one non-payer participant at 100%", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    fireEvent.click(screen.getByLabelText("Ativar Owner"));

    const confirmButton = screen.getByRole("button", { name: "Confirmar" });
    expect(confirmButton).toBeEnabled();

    fireEvent.click(confirmButton);

    await waitFor(() => expect(createSplitMock).toHaveBeenCalledTimes(1));
    const firstCall = createSplitMock.mock.calls[0]?.[0];
    expect(firstCall.participants).toEqual([
      { userId: "user-2", shareBps: 10000 },
    ]);
    expect(firstCall.participants).toHaveLength(1);
  });

  it("keeps credit splits disabled with a single positive participant", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByRole("tab", { name: "Receitas" }));

    await waitFor(() =>
      expect(screen.getByText("Salário")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("Salário"));
    fireEvent.click(screen.getByText("Adicionar"));
    fireEvent.click(screen.getByLabelText("Ativar Member"));

    expect(
      screen.getByText(
        "Transações de crédito precisam de mais de um participante com percentual maior que 0."
      )
    ).toBeInTheDocument();

    const confirmButton = screen.getByRole("button", { name: "Confirmar" });
    expect(confirmButton).toBeDisabled();

    fireEvent.click(confirmButton);
    expect(createSplitMock).not.toHaveBeenCalled();
  });

  it("keeps percent inputs clamped while editing default equal split weights", async () => {
    mockGroupMembers = [
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    const getOwnerInput = () =>
      screen.getByLabelText("Percentual de Owner") as HTMLInputElement;

    fireEvent.change(getOwnerInput(), { target: { value: "" } });

    expect(
      screen.getByText("A soma dos percentuais precisa ser 100%.")
    ).toBeInTheDocument();

    fireEvent.change(getOwnerInput(), { target: { value: "80" } });

    await waitFor(() =>
      expect(
        screen.queryByText("A soma dos percentuais precisa ser 100%.")
      ).not.toBeInTheDocument()
    );
    expect(getOwnerInput()).toHaveValue("33");

    fireEvent.change(getOwnerInput(), { target: { value: "12,5" } });
    expect(getOwnerInput()).toHaveValue("13");
  });

  it("redistributes shares when toggling a member off", async () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    fireEvent.click(screen.getByLabelText("Ativar Member 2"));

    const ownerInput = screen.getByLabelText(
      "Percentual de Owner"
    ) as HTMLInputElement;
    const member2Input = screen.getByLabelText(
      "Percentual de Member 2"
    ) as HTMLInputElement;
    const member3Input = screen.getByLabelText(
      "Percentual de Member 3"
    ) as HTMLInputElement;

    await waitFor(() => expect(ownerInput).toHaveValue("50"));
    expect(member3Input).toHaveValue("50");
    expect(member2Input).toHaveValue("0");
  });

  it("renders both balance sections from backend balances payload", () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          email: "member@test.com",
          imageUrl: null,
          amountCents: 5480,
        },
      ],
      owedToYou: [
        {
          userId: "user-3",
          name: "Friend",
          email: "friend@test.com",
          imageUrl: null,
          amountCents: 1200,
        },
      ],
    });

    render(<GroupExpensesPage />);

    expect(screen.getByText("Você está devendo")).toBeInTheDocument();
    expect(screen.getByText("Está devendo você")).toBeInTheDocument();
    expect(screen.getByText("Member")).toBeInTheDocument();
    expect(screen.getByText("Friend")).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?54,80/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?12,00/)).toBeInTheDocument();
    expect(screen.queryByText("Saldos pendentes")).not.toBeInTheDocument();
  });

  it("renders only youOwe entries when the current user only owes others", () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          email: "member@test.com",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });

    render(<GroupExpensesPage />);

    expect(screen.getByText("Você está devendo")).toBeInTheDocument();
    expect(screen.queryByText("Está devendo você")).not.toBeInTheDocument();
    expect(screen.getByText(/R\$\s?80,00/)).toBeInTheDocument();
    expect(screen.getByText("Acertar contas")).toBeInTheDocument();
  });

  it("renders settled balance state with third-party pendencies", () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];
    mockSplits = [
      {
        id: "split-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-1",
        createdByUserId: "user-2",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-settled-1",
            userId: "user-2",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
          },
          {
            id: "participant-settled-2",
            userId: "user-3",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
          },
        ],
        unifiedTransaction: {
          id: "tx-1",
          userId: "user-2",
          transactionName: "Compra",
          amount: 80,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
    ];
    mockBalances = buildMockBalances({
      youOwe: [],
      owedToYou: [],
    });

    render(<GroupExpensesPage />);

    expect(screen.getByText("Vocês estão quites")).toBeInTheDocument();
    expect(screen.queryByText("R$0,00")).not.toBeInTheDocument();
    expect(screen.queryByText("Saldos pendentes")).not.toBeInTheDocument();
  });

  it("shows settled heading only once even with multiple settled members", () => {
    const checkpointAt = new Date("2026-03-04T10:00:00.000Z").toISOString();
    mockSplits = [];
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];
    mockCheckpoint = {
      latestCheckpointAt: checkpointAt,
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt,
          previousCheckpointAt: null,
        },
      ],
    };

    render(<GroupExpensesPage />);

    expect(screen.getAllByText("Vocês estão quites")).toHaveLength(1);
    expect(screen.queryByText("R$0,00")).not.toBeInTheDocument();
  });

  it("renders retry empty state when balances query fails", async () => {
    mockBalancesError = new Error("Erro ao buscar saldo");

    render(<GroupExpensesPage />);

    expect(
      screen.getByText("Não foi possível carregar os itens")
    ).toBeInTheDocument();
    expect(screen.getByText("Tentar novamente")).toBeInTheDocument();
  });

  it("renders dedicated settlement card in list", () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockSettlements = [
      {
        id: "settlement-1",
        transactionDateTime: new Date().toISOString(),
        payerName: "Owner",
        recipientName: "Ana",
        transactionName: "PIX para Ana",
        amount: 80,
        amountCents: 8000,
        ignoredAmountCents: 0,
      },
    ];

    render(<GroupExpensesPage />);

    expect(screen.getByText("Acertar contas")).toBeInTheDocument();
    expect(screen.getByText("Pagamento registrado")).toBeInTheDocument();
    expect(screen.getByText("Owner -> Ana")).toBeInTheDocument();
    expect(screen.getByText("PIX para Ana")).toBeInTheDocument();
    expect(screen.getAllByText("R$ 80,00").length).toBeGreaterThan(0);
  });

  it("hides settle button when user only has amount to receive", () => {
    mockBalances = buildMockBalances({
      youOwe: [],
      owedToYou: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
    });

    render(<GroupExpensesPage />);

    expect(screen.queryByText("Acertar contas")).not.toBeInTheDocument();
    expect(screen.getByText("Está devendo você")).toBeInTheDocument();
  });

  it("hides settle drawer actions after payment registration success", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-tx-1",
        name: "PIX para Ana",
        recipientName: "Ana",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
    ];

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    expect(screen.getByText("Buscando pagamento")).toBeInTheDocument();

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("PIX para Ana")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("PIX para Ana"));
    fireEvent.click(screen.getByText("Continuar"));
    fireEvent.click(screen.getByRole("button", { name: /(Ana|Member)/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(createSettlementMock).toHaveBeenCalledWith({
        groupId: "group-1",
        unifiedTransactionId: "settlement-tx-1",
        recipientUserId: "user-2",
      })
    );

    await waitFor(() =>
      expect(screen.queryByText("Continuar")).not.toBeInTheDocument()
    );
    expect(screen.queryByText("Fechar")).not.toBeInTheDocument();
  });

  it("shows an explicit warning when part of a registered PIX is ignored", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-tx-1",
        name: "PIX para Ana",
        recipientName: "Ana",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
    ];
    createSettlementMock.mockResolvedValueOnce({
      id: "settlement-created",
      groupId: "group-1",
      unifiedTransactionId: "settlement-tx-1",
      payerName: "Owner",
      recipientName: "Ana",
      direction: "OUTGOING",
      counterpartyName: "Ana",
      transactionName: "PIX para Ana",
      amount: 80,
      amountCents: 8000,
      ignoredAmountCents: 0,
      transactionDateTime: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    });

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("PIX para Ana")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("PIX para Ana"));
    fireEvent.click(screen.getByText("Continuar"));
    fireEvent.click(screen.getByRole("button", { name: /(Ana|Member)/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(
        screen.getByText("1 pagamento registrado com sucesso.")
      ).toBeInTheDocument()
    );
  });

  it("supports register batch selection and shows partial-success feedback", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-ok",
        name: "PIX 1",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
      {
        id: "settlement-fail",
        name: "PIX 2",
        amount: 50,
        dateTime: new Date().toISOString(),
      },
    ];
    createSettlementMock
      .mockResolvedValueOnce({
        id: "settlement-created",
        groupId: "group-1",
        unifiedTransactionId: "settlement-ok",
      })
      .mockRejectedValueOnce(new Error("Falha teste"));

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() => expect(screen.getByText("PIX 1")).toBeInTheDocument());
    fireEvent.click(screen.getByText("PIX 1"));
    fireEvent.click(screen.getByText("PIX 2"));
    fireEvent.click(screen.getByText("Continuar"));
    fireEvent.click(screen.getByRole("button", { name: /(Ana|Member)/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSettlementMock).toHaveBeenCalledTimes(2));
    expect(createSettlementMock).toHaveBeenNthCalledWith(1, {
      groupId: "group-1",
      unifiedTransactionId: "settlement-ok",
      recipientUserId: "user-2",
    });
    expect(createSettlementMock).toHaveBeenNthCalledWith(2, {
      groupId: "group-1",
      unifiedTransactionId: "settlement-fail",
      recipientUserId: "user-2",
    });
    await waitFor(() =>
      expect(
        screen.getByText("1 pagamento registrado. 1 falhou.")
      ).toBeInTheDocument()
    );
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Registro parcial concluído",
        variant: "destructive",
      })
    );
  });

  it("requires member selection in register.selectMember and allows returning to the previous step", async () => {
    mockGroupMembers = [
      ...mockGroupMembers,
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Carla", email: "carla@test.com" },
      },
    ];
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
        {
          userId: "user-3",
          name: "Carla",
          imageUrl: null,
          amountCents: 2000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-1",
        name: "PIX 1",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
    ];

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() => expect(screen.getByText("PIX 1")).toBeInTheDocument());
    fireEvent.click(screen.getByText("PIX 1"));
    fireEvent.click(screen.getByText("Continuar"));

    const settleDialog = screen.getAllByRole("dialog").find(dialog =>
      within(dialog).queryByRole("heading", {
        name: "Selecionar quem recebeu",
      })
    );
    if (!settleDialog) {
      throw new Error("Settle dialog not found");
    }
    const confirmButton = within(settleDialog).getByRole("button", {
      name: "Confirmar",
    });
    expect(confirmButton).toBeDisabled();

    fireEvent.click(
      within(settleDialog).getByRole("button", { name: /(Ana|Member)/ })
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Confirmar" })).toBeEnabled()
    );

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByText("Registrar pagamento")).toBeInTheDocument();
    expect(screen.getByText("PIX 1")).toBeInTheDocument();
  });

  it("shows failure feedback when all selected settlements fail to register", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-fail-1",
        name: "PIX 1",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
      {
        id: "settlement-fail-2",
        name: "PIX 2",
        amount: 50,
        dateTime: new Date().toISOString(),
      },
    ];
    createSettlementMock
      .mockRejectedValueOnce(new Error("Falha 1"))
      .mockRejectedValueOnce(new Error("Falha 2"));

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() => expect(screen.getByText("PIX 1")).toBeInTheDocument());
    fireEvent.click(screen.getByText("PIX 1"));
    fireEvent.click(screen.getByText("PIX 2"));
    fireEvent.click(screen.getByText("Continuar"));
    fireEvent.click(screen.getByRole("button", { name: /(Ana|Member)/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSettlementMock).toHaveBeenCalledTimes(2));
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Não foi possível registrar",
        description: expect.stringContaining(
          "2 pagamentos não puderam ser registrados."
        ),
        variant: "destructive",
      })
    );
    expect(
      screen.queryByText("2 pagamentos registrados. 0 falharam.")
    ).not.toBeInTheDocument();
  });

  it("enters register.syncing and attaches to an existing running sync", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-tx-1",
        name: "PIX para Ana",
        recipientName: "Ana",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
    ];
    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";

    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    expect(screen.getByText("Buscando pagamento")).toBeInTheDocument();
    expect(syncJobStartMock).toHaveBeenCalledTimes(1);

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("Registrar pagamento")).toBeInTheDocument()
    );
    expect(refetchEligibleSettlementPixMock).toHaveBeenCalled();
    expect(screen.getByText("PIX para Ana")).toBeInTheDocument();
  });

  it("exits register.syncing when sync reaches categorization-enqueued", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockEligibleSettlementPix = [
      {
        id: "settlement-tx-1",
        name: "PIX para Ana",
        recipientName: "Ana",
        amount: 80,
        dateTime: new Date().toISOString(),
      },
    ];
    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    mockSyncJobStep = null;

    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    expect(screen.getByText("Buscando pagamento")).toBeInTheDocument();

    mockSyncJobStep = "categorization-enqueued";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("Registrar pagamento")).toBeInTheDocument()
    );
    expect(refetchEligibleSettlementPixMock).toHaveBeenCalled();
    expect(screen.getByText("PIX para Ana")).toBeInTheDocument();
  });

  it("shows sync-aware empty state without retry or sticky footer actions", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";

    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("Pagamento não encontrado")).toBeInTheDocument()
    );
    expect(screen.queryByText("Registrar pagamento")).not.toBeInTheDocument();
    expect(screen.queryByText("Tentar novamente")).not.toBeInTheDocument();
    expect(screen.queryByText("Confirmar")).not.toBeInTheDocument();
    expect(screen.queryByText("Voltar")).not.toBeInTheDocument();
  });

  it("shows a destructive toast and exits loading when sync start fails", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    syncJobStartMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 429,
        data: {
          error:
            "Limite de sincronizações atingido. Tente novamente em alguns minutos",
        },
      },
    });

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não foi possível sincronizar agora",
          description:
            "Limite de sincronizações atingido. Tente novamente em alguns minutos",
          variant: "destructive",
        })
      )
    );
    expect(refetchEligibleSettlementPixMock).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByText("Pagamento não encontrado")).toBeInTheDocument()
    );
    expect(screen.queryByText("Registrar pagamento")).not.toBeInTheDocument();
  });

  it("hides Voltar during register.syncing", () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    expect(screen.getByText("Buscando pagamento")).toBeInTheDocument();
    expect(screen.queryByText("Voltar")).not.toBeInTheDocument();
  });

  it("shows historical settlement candidates with checkpoint divider and requires inline confirmation", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockCheckpoint = {
      latestCheckpointAt: "2026-03-20T12:00:00.000Z",
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt: "2026-03-20T12:00:00.000Z",
          previousCheckpointAt: null,
        },
      ],
    };
    mockEligibleSettlementPix = [
      {
        id: "settlement-current",
        name: "PIX recente",
        recipientName: "Ana",
        amount: 80,
        dateTime: "2026-03-21T09:00:00.000Z",
      },
      {
        id: "settlement-historical",
        name: "PIX histórico",
        recipientName: "Ana",
        amount: 80,
        dateTime: "2026-03-18T09:00:00.000Z",
      },
    ];

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("PIX recente")).toBeInTheDocument()
    );
    expect(screen.queryByText("PIX histórico")).not.toBeInTheDocument();
    expect(
      screen.getAllByText("Mostrar todos os itens").length
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);
    await waitFor(() =>
      expect(screen.getByText("PIX histórico")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByText("PIX histórico"));
    fireEvent.click(screen.getByText("Continuar"));
    fireEvent.click(screen.getByRole("button", { name: /(Ana|Member)/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(screen.getByText("Desfazer acerto de contas")).toBeInTheDocument()
    );
    expect(screen.getByText("Continuar")).toBeInTheDocument();
    expect(screen.getByText("Voltar")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Continuar"));

    await waitFor(() =>
      expect(createSettlementMock).toHaveBeenCalledWith({
        groupId: "group-1",
        unifiedTransactionId: "settlement-historical",
        recipientUserId: "user-2",
      })
    );
  });

  it("reveals settlement historical checkpoints in cascade (latest first)", async () => {
    const newestCheckpointAt = "2026-03-20T12:00:00.000Z";
    const olderCheckpointAt = "2026-03-10T12:00:00.000Z";
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Ana",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    mockCheckpoint = {
      latestCheckpointAt: newestCheckpointAt,
      historicalSplitCount: 2,
      checkpoints: [
        {
          checkpointAt: newestCheckpointAt,
          previousCheckpointAt: olderCheckpointAt,
        },
        {
          checkpointAt: olderCheckpointAt,
          previousCheckpointAt: null,
        },
      ],
    };
    mockEligibleSettlementPix = [
      {
        id: "settlement-current",
        name: "PIX recente",
        recipientName: "Ana",
        amount: 80,
        dateTime: "2026-03-21T09:00:00.000Z",
      },
      {
        id: "settlement-historical-newest",
        name: "PIX checkpoint recente",
        recipientName: "Ana",
        amount: 80,
        dateTime: "2026-03-18T09:00:00.000Z",
      },
      {
        id: "settlement-historical-older",
        name: "PIX checkpoint antigo",
        recipientName: "Ana",
        amount: 80,
        dateTime: "2026-03-08T09:00:00.000Z",
      },
    ];

    mockSyncJobId = "sync-job-1";
    mockSyncJobStatus = "RUNNING";
    const { rerender } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Registrar pagamento"));

    mockSyncJobStatus = "SUCCESS";
    rerender(<GroupExpensesPage />);

    await waitFor(() =>
      expect(screen.getByText("PIX recente")).toBeInTheDocument()
    );

    expect(
      screen.queryByText("PIX checkpoint recente")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("PIX checkpoint antigo")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);

    await waitFor(() => {
      expect(screen.getByText("PIX checkpoint recente")).toBeInTheDocument();
    });

    expect(screen.queryByText("PIX checkpoint antigo")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByText("Mostrar todos os itens").at(-1)!);

    await waitFor(() => {
      expect(screen.getByText("PIX checkpoint antigo")).toBeInTheDocument();
    });
  });

  it("auto-fills PIX copy/paste code when entering pay.pix", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    generateSplitGroupPixCodeMock.mockResolvedValueOnce({
      copyPasteCode: "000201AUTOCPF",
      txid: "txid-cpf",
      recipientMemberId: "member-2",
      keyType: "cpf",
      amountCents: 8000,
    });

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Fazer pagamento"));
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(generateSplitGroupPixCodeMock).toHaveBeenCalledWith({
        groupId: "group-1",
        recipientMemberId: "member-2",
        keyType: "cpf",
        amountCents: 8000,
      })
    );

    await waitFor(() =>
      expect(screen.getByLabelText("PIX Copia e Cola (CPF)")).toHaveValue(
        "000201AUTOCPF"
      )
    );
    expect(screen.getByText("Copiar")).toBeEnabled();
  });

  it("shows only members with outstanding debt in the payment selection list", () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member 2",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [
        {
          userId: "user-3",
          name: "Member 3",
          imageUrl: null,
          amountCents: 3000,
        },
      ],
    });
    mockBalances.currentUserBalanceView = {
      ...mockBalances.currentUserBalanceView,
      youOwe: [
        ...mockBalances.currentUserBalanceView.youOwe,
        {
          payerUserId: "user-1",
          payerName: "Owner",
          payerImageUrl: null,
          recipientUserId: "user-3",
          recipientName: "Member 3",
          recipientImageUrl: null,
          amountCents: 3000,
        },
      ],
      youOweTotalCents: 11000,
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Fazer pagamento"));

    expect(
      screen.getByRole("button", { name: /Member 2/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Member 3/ })
    ).not.toBeInTheDocument();
  });

  it("regenerates PIX code when switching from CPF to E-mail", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    generateSplitGroupPixCodeMock
      .mockResolvedValueOnce({
        copyPasteCode: "000201CPF",
        txid: "txid-cpf",
        recipientMemberId: "member-2",
        keyType: "cpf",
        amountCents: 8000,
      })
      .mockResolvedValueOnce({
        copyPasteCode: "000201EMAIL",
        txid: "txid-email",
        recipientMemberId: "member-2",
        keyType: "email",
        amountCents: 8000,
      });

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Fazer pagamento"));
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(screen.getByLabelText("PIX Copia e Cola (CPF)")).toHaveValue(
        "000201CPF"
      )
    );

    fireEvent.click(screen.getByRole("tab", { name: "E-mail" }));

    await waitFor(() =>
      expect(generateSplitGroupPixCodeMock).toHaveBeenNthCalledWith(2, {
        groupId: "group-1",
        recipientMemberId: "member-2",
        keyType: "email",
        amountCents: 8000,
      })
    );
    await waitFor(() =>
      expect(screen.getByLabelText("PIX Copia e Cola (E-mail)")).toHaveValue(
        "000201EMAIL"
      )
    );
  });

  it("keeps copy disabled and shows toast when PIX code generation fails", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    generateSplitGroupPixCodeMock.mockRejectedValueOnce(
      new Error("Chave Pix indisponível para o membro selecionado")
    );

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Fazer pagamento"));
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Não foi possível gerar o código Pix",
          description: "Chave Pix indisponível para o membro selecionado",
          variant: "destructive",
        })
      )
    );

    expect(screen.getByLabelText("PIX Copia e Cola (CPF)")).toHaveValue("");
    expect(screen.getByText("Copiar")).toBeDisabled();
  });

  it("shows success toast when copying PIX code", async () => {
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          imageUrl: null,
          amountCents: 8000,
        },
      ],
      owedToYou: [],
    });
    generateSplitGroupPixCodeMock.mockResolvedValueOnce({
      copyPasteCode: "000201AUTOCPF",
      txid: "txid-cpf",
      recipientMemberId: "member-2",
      keyType: "cpf",
      amountCents: 8000,
    });

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Acertar contas"));
    fireEvent.click(screen.getByText("Fazer pagamento"));
    fireEvent.click(screen.getByRole("button", { name: /Member/ }));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() =>
      expect(screen.getByLabelText("PIX Copia e Cola (CPF)")).toHaveValue(
        "000201AUTOCPF"
      )
    );

    fireEvent.click(screen.getByText("Copiar"));

    await waitFor(() =>
      expect(clipboardWriteTextMock).toHaveBeenCalledWith("000201AUTOCPF")
    );
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "success",
          title: "Código Pix copiado",
          description: "Cole no app do banco para pagar",
        })
      )
    );
    expect(screen.getByText("Copiado")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.getByText("Copiar")).toBeInTheDocument(),
      { timeout: 2000 }
    );
  });

  it("renders loading skeleton while balances query is loading", () => {
    mockIsLoadingBalances = true;

    const { container } = render(<GroupExpensesPage />);

    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0
    );
    expect(screen.queryByText("Saldos pendentes")).not.toBeInTheDocument();
  });

  it("shows debit label direction when a CREDITO split is paid by current user", () => {
    mockSplits = [
      {
        id: "split-credit-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-credit-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-credit-1",
            userId: "user-1",
            shareBps: 5000,
            shareAmountCents: 3000,
            user: { id: "user-1", name: "Owner", email: "owner@test.com" },
          },
          {
            id: "participant-credit-2",
            userId: "user-2",
            shareBps: 5000,
            shareAmountCents: 3000,
            user: { id: "user-2", name: "Member", email: "member@test.com" },
          },
        ],
        unifiedTransaction: {
          id: "tx-credit-1",
          userId: "user-1",
          transactionName: "Cashback",
          amount: 60,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "CREDITO",
        },
      },
    ];

    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-2",
          name: "Member",
          email: "member@test.com",
          imageUrl: null,
          amountCents: 3000,
        },
      ],
      owedToYou: [],
    });

    render(<GroupExpensesPage />);

    expect(screen.getByText("Você está devendo")).toBeInTheDocument();
    expect(screen.getAllByText(/R\$\s?30,00/).length).toBeGreaterThan(0);
  });

  it("renders avatar image and fallbacks based on member data", () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: {
          id: "user-2",
          name: "Bia",
          email: "bia@test.com",
          imageUrl: "https://example.com/avatar.png",
        },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "", email: "" },
      },
    ];

    mockSplits = [
      {
        id: "split-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-1",
            userId: "user-1",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-1", name: "Owner", email: "owner@test.com" },
          },
          {
            id: "participant-2",
            userId: "user-2",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-2", name: "Bia", email: "bia@test.com" },
          },
        ],
        unifiedTransaction: {
          id: "tx-1",
          userId: "user-1",
          transactionName: "Compra",
          amount: 50,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
      {
        id: "split-2",
        groupId: "group-1",
        unifiedTransactionId: "tx-2",
        createdByUserId: "user-3",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [
          {
            id: "participant-3",
            userId: "user-1",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-1", name: "Owner", email: "owner@test.com" },
          },
          {
            id: "participant-4",
            userId: "user-3",
            shareBps: 5000,
            shareAmountCents: 2500,
            user: { id: "user-3", name: "", email: "" },
          },
        ],
        unifiedTransaction: {
          id: "tx-2",
          userId: "user-3",
          transactionName: "Compra 2",
          amount: 50,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
    ];
    mockBalances = buildMockBalances({
      youOwe: [
        {
          userId: "user-3",
          name: "Membro",
          email: "",
          imageUrl: null,
          amountCents: 2500,
        },
      ],
      owedToYou: [
        {
          userId: "user-2",
          name: "Bia",
          imageUrl: "https://example.com/avatar.png",
          amountCents: 2500,
        },
      ],
    });

    render(<GroupExpensesPage />);

    expect(screen.getByAltText("Bia")).toBeInTheDocument();
    expect(screen.getAllByText("ME").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Membro").length).toBeGreaterThan(0);
  });

  it("submits default equal split participants in stable userId order", async () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalled());

    const firstCall = createSplitMock.mock.calls[0]?.[0];
    expect(firstCall.participants).toEqual([
      { userId: "user-1", shareBps: 3334 },
      { userId: "user-2", shareBps: 3333 },
      { userId: "user-3", shareBps: 3333 },
    ]);
  });

  it("sends only positive-share selected participants when a member is unchecked", async () => {
    mockGroupMembers = [
      {
        id: "member-1",
        userId: "user-1",
        groupId: "group-1",
        role: "OWNER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-1", name: "Owner", email: "owner@test.com" },
      },
      {
        id: "member-2",
        userId: "user-2",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-2", name: "Member 2", email: "m2@test.com" },
      },
      {
        id: "member-3",
        userId: "user-3",
        groupId: "group-1",
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
        joinedAt: null,
        leftAt: null,
        user: { id: "user-3", name: "Member 3", email: "m3@test.com" },
      },
    ];

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    fireEvent.click(screen.getByLabelText("Ativar Member 3"));
    fireEvent.click(screen.getByText("Confirmar"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalled());

    const firstCall = createSplitMock.mock.calls[0]?.[0];
    expect(firstCall.participants).toEqual([
      { userId: "user-1", shareBps: 5000 },
      { userId: "user-2", shareBps: 5000 },
    ]);
    expect(firstCall.participants).toHaveLength(2);
  });

  it("keeps confirm disabled and shows inline warning with no selected participants", () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));
    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar"));

    fireEvent.click(screen.getByLabelText("Ativar Owner"));
    fireEvent.click(screen.getByLabelText("Ativar Member"));

    expect(
      screen.getByText("Selecione pelo menos 1 participante para dividir.")
    ).toBeInTheDocument();

    const confirmButton = screen.getByRole("button", { name: "Confirmar" });
    expect(confirmButton).toBeDisabled();

    fireEvent.click(confirmButton);
    expect(createSplitMock).not.toHaveBeenCalled();
  });

  it("renders checkpoint divider and hides historical items by default", () => {
    mockSplits = [
      {
        id: "split-current-1",
        groupId: "group-1",
        unifiedTransactionId: "tx-current-1",
        createdByUserId: "user-1",
        createdAt: new Date(),
        voidedAt: null,
        group: { id: "group-1", name: "Grupo", icon: null },
        participants: [],
        unifiedTransaction: {
          id: "tx-current-1",
          userId: "user-1",
          transactionName: "Compra atual",
          amount: 100,
          brazilianAmount: null,
          currency: "BRL",
          transactionDateTime: new Date().toISOString(),
          creditDebitType: "DEBITO",
        },
      },
    ];
    const checkpointAt = new Date("2026-03-04T10:00:00.000Z").toISOString();
    mockHistoricalSplitsByRange = {
      [buildHistoryRangeKey(checkpointAt, null)]: [
        {
          id: "split-old-1",
          groupId: "group-1",
          unifiedTransactionId: "tx-old-1",
          createdByUserId: "user-1",
          createdAt: new Date("2026-03-01T10:00:00.000Z"),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [],
          unifiedTransaction: {
            id: "tx-old-1",
            userId: "user-1",
            transactionName: "Compra antiga",
            amount: 90,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: new Date(
              "2026-03-01T10:00:00.000Z"
            ).toISOString(),
            creditDebitType: "DEBITO",
          },
        },
      ],
    };
    mockCheckpoint = {
      latestCheckpointAt: checkpointAt,
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt,
          previousCheckpointAt: null,
        },
      ],
    };

    render(<GroupExpensesPage />);

    expect(screen.getByText(/CONTAS ACERTADAS/i)).toBeInTheDocument();
    expect(screen.getByText("Mostrar todos os itens")).toBeInTheDocument();
    expect(screen.queryByText("Compra antiga")).not.toBeInTheDocument();
  });

  it("reveals historical items after clicking Mostrar todos os itens", async () => {
    mockSplits = [];
    const checkpointAt = new Date("2026-03-04T10:00:00.000Z").toISOString();
    mockHistoricalSplitsByRange = {
      [buildHistoryRangeKey(checkpointAt, null)]: [
        {
          id: "split-old-1",
          groupId: "group-1",
          unifiedTransactionId: "tx-old-1",
          createdByUserId: "user-1",
          createdAt: new Date("2026-03-01T10:00:00.000Z"),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [],
          unifiedTransaction: {
            id: "tx-old-1",
            userId: "user-1",
            transactionName: "Compra antiga",
            amount: 90,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: new Date(
              "2026-03-01T10:00:00.000Z"
            ).toISOString(),
            creditDebitType: "DEBITO",
          },
        },
      ],
    };
    mockCheckpoint = {
      latestCheckpointAt: checkpointAt,
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt,
          previousCheckpointAt: null,
        },
      ],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Mostrar todos os itens"));

    await waitFor(() => {
      expect(screen.getByText("Compra antiga")).toBeInTheDocument();
    });
  });

  it("reveals historical settlements mixed into checkpoint history", async () => {
    mockSplits = [];
    const checkpointAt = new Date("2026-03-04T10:00:00.000Z").toISOString();
    mockHistoricalSplitsByRange = {
      [buildHistoryRangeKey(checkpointAt, null)]: [
        {
          id: "split-old-1",
          groupId: "group-1",
          unifiedTransactionId: "tx-old-1",
          createdByUserId: "user-1",
          createdAt: new Date("2026-03-01T10:00:00.000Z"),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [],
          unifiedTransaction: {
            id: "tx-old-1",
            userId: "user-1",
            transactionName: "Compra antiga",
            amount: 90,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: new Date(
              "2026-03-01T10:00:00.000Z"
            ).toISOString(),
            creditDebitType: "DEBITO",
          },
        },
      ],
    };
    mockHistoricalSettlementsByRange = {
      [buildHistoryRangeKey(checkpointAt, null)]: [
        {
          id: "settlement-old-1",
          transactionDateTime: new Date(
            "2026-03-02T08:30:00.000Z"
          ).toISOString(),
          payerName: "Owner",
          recipientName: "Ana",
          transactionName: "PIX antigo para Ana",
          amount: 80,
          amountCents: 8000,
          ignoredAmountCents: 0,
        },
      ],
    };
    mockCheckpoint = {
      latestCheckpointAt: checkpointAt,
      historicalSplitCount: 1,
      checkpoints: [
        {
          checkpointAt,
          previousCheckpointAt: null,
        },
      ],
    };

    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("Mostrar todos os itens"));

    await waitFor(() => {
      expect(screen.getByText("Compra antiga")).toBeInTheDocument();
      expect(
        screen.getAllByText("Pagamento registrado").length
      ).toBeGreaterThan(0);
      expect(screen.getByText("PIX antigo para Ana")).toBeInTheDocument();
    });
  });

  it("reveals historical checkpoints in cascade (latest first)", async () => {
    const newestCheckpointAt = new Date(
      "2026-03-10T10:00:00.000Z"
    ).toISOString();
    const olderCheckpointAt = new Date(
      "2026-03-04T10:00:00.000Z"
    ).toISOString();

    mockSplits = [];
    mockHistoricalSplitsByRange = {
      [buildHistoryRangeKey(newestCheckpointAt, olderCheckpointAt)]: [
        {
          id: "split-old-2",
          groupId: "group-1",
          unifiedTransactionId: "tx-old-2",
          createdByUserId: "user-1",
          createdAt: new Date("2026-03-08T10:00:00.000Z"),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [],
          unifiedTransaction: {
            id: "tx-old-2",
            userId: "user-1",
            transactionName: "Compra checkpoint recente",
            amount: 110,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: new Date(
              "2026-03-08T10:00:00.000Z"
            ).toISOString(),
            creditDebitType: "DEBITO",
          },
        },
      ],
      [buildHistoryRangeKey(olderCheckpointAt, null)]: [
        {
          id: "split-old-1",
          groupId: "group-1",
          unifiedTransactionId: "tx-old-1",
          createdByUserId: "user-1",
          createdAt: new Date("2026-03-02T10:00:00.000Z"),
          voidedAt: null,
          group: { id: "group-1", name: "Grupo", icon: null },
          participants: [],
          unifiedTransaction: {
            id: "tx-old-1",
            userId: "user-1",
            transactionName: "Compra checkpoint antigo",
            amount: 90,
            brazilianAmount: null,
            currency: "BRL",
            transactionDateTime: new Date(
              "2026-03-02T10:00:00.000Z"
            ).toISOString(),
            creditDebitType: "DEBITO",
          },
        },
      ],
    };
    mockCheckpoint = {
      latestCheckpointAt: newestCheckpointAt,
      historicalSplitCount: 2,
      checkpoints: [
        {
          checkpointAt: newestCheckpointAt,
          previousCheckpointAt: olderCheckpointAt,
        },
        {
          checkpointAt: olderCheckpointAt,
          previousCheckpointAt: null,
        },
      ],
    };

    render(<GroupExpensesPage />);

    expect(screen.getAllByText(/CONTAS ACERTADAS/i)).toHaveLength(1);
    expect(screen.getAllByText("Mostrar todos os itens")).toHaveLength(1);
    expect(
      screen.queryByText("Compra checkpoint recente")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Compra checkpoint antigo")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Mostrar todos os itens"));

    await waitFor(() => {
      expect(screen.getByText("Compra checkpoint recente")).toBeInTheDocument();
    });

    expect(screen.getAllByText(/CONTAS ACERTADAS/i)).toHaveLength(2);
    expect(screen.getAllByText("Mostrar todos os itens")).toHaveLength(1);
    expect(
      screen.queryByText("Compra checkpoint antigo")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Mostrar todos os itens"));
    await waitFor(() => {
      expect(screen.getByText("Compra checkpoint antigo")).toBeInTheDocument();
    });

    expect(
      screen.queryByText("Mostrar todos os itens")
    ).not.toBeInTheDocument();
  });

  it("does not apply after:hidden on this screen drawer content", () => {
    const { container } = render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar item"));

    expect(container.querySelector(".after\\:hidden")).not.toBeInTheDocument();
  });
});
