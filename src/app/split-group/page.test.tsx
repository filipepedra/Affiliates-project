import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import GroupsPage from "./page";
import type React from "react";

const replaceMock = jest.fn();
let mockGroups: Array<Record<string, unknown>> = [];
let mockSearchParams = new URLSearchParams();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => ({
    get: (key: string) => mockSearchParams.get(key),
  }),
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/hooks/use-groups", () => ({
  useGroups: () => ({
    groups: mockGroups,
    isLoading: false,
  }),
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({
    open,
    children,
    onOpenChange,
  }: {
    open: boolean;
    children: React.ReactNode;
    onOpenChange?: (open: boolean) => void;
  }) =>
    open ? (
      <div data-testid="drawer" onClick={() => onOpenChange?.(false)}>
        {children}
      </div>
    ) : null,
  DrawerContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/empty-state", () => ({
  EmptyState: ({
    titleText,
    bodyText,
  }: {
    titleText: string;
    bodyText: string;
  }) => (
    <div>
      <div>{titleText}</div>
      <div>{bodyText}</div>
    </div>
  ),
}));

jest.mock("@/components/title-header", () => ({
  TitleHeader: ({
    titleText,
  }: {
    titleText: string;
    backButtonFunction?: () => void;
  }) => <div>{titleText}</div>,
}));

jest.mock("@/components/box-button", () => ({
  BoxButton: ({ titleText }: { titleText: string }) => <div>{titleText}</div>,
}));

jest.mock("@/lib/expense-splitting/group-icons", () => ({
  getGroupIcon: () => () => null,
}));

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div />,
}));

describe("GroupsPage leave success drawer", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    mockGroups = [];
    mockSearchParams = new URLSearchParams();
  });

  it("does not show the success drawer by default", () => {
    render(<GroupsPage />);

    expect(screen.queryByText("Saída concluída")).not.toBeInTheDocument();
  });

  it("opens the success drawer when leaveSuccess is present", () => {
    mockSearchParams = new URLSearchParams("leaveSuccess=1");

    render(<GroupsPage />);

    expect(screen.getByText("Saída concluída")).toBeInTheDocument();
    expect(screen.getAllByText("Você saiu do grupo com sucesso.")).toHaveLength(
      2
    );
  });

  it("navigates back to /split-group when success drawer is closed", () => {
    mockSearchParams = new URLSearchParams("leaveSuccess=1");

    render(<GroupsPage />);

    fireEvent.click(screen.getByTestId("drawer"));

    expect(replaceMock).toHaveBeenCalledWith("/split-group");
  });
});
