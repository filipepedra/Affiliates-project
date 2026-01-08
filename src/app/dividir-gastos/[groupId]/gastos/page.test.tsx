import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import GroupExpensesPage from "./page";
import type React from "react";

const createSplitMock = jest.fn().mockResolvedValue({});

jest.mock("next/navigation", () => ({
  useParams: () => ({ groupId: "group-1" }),
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => "/dividir-gastos/group-1/gastos",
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
      members: [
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
      ],
    },
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-transaction-splits", () => ({
  useTransactionSplits: () => ({
    splits: [],
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-eligible-unified-transactions", () => ({
  useEligibleUnifiedTransactions: () => ({
    transactions: [
      {
        id: "tx-1",
        name: "Compra no mercado",
        amount: 120.5,
        dateTime: new Date().toISOString(),
      },
    ],
    isLoading: false,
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
    deleteSplit: jest.fn(),
    isLoading: false,
  }),
}));

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: jest.fn() }),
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
        get: () => (props: React.HTMLAttributes<HTMLDivElement>) => (
          <div {...props} />
        ),
      }
    ),
    useReducedMotion: () => true,
  };
});

describe("GroupExpensesPage drawer flow", () => {
  it("opens the drawer and submits selected transactions", async () => {
    render(<GroupExpensesPage />);

    fireEvent.click(screen.getByText("+ Adicionar gastos"));
    expect(screen.getByText("Adicionar selecionados")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Compra no mercado"));
    fireEvent.click(screen.getByText("Adicionar selecionados"));

    await waitFor(() => expect(createSplitMock).toHaveBeenCalled());
  });
});
