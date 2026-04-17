import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import AdminFinancasPage from "./page";
import { useAdminFinancesHooks } from "@/hooks/use-admin-finances-hooks";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";

jest.mock("@/hooks/use-admin-finances-hooks", () => ({
  useAdminFinancesHooks: jest.fn(),
}));

jest.mock("@/hooks/use-admin-user-selection", () => ({
  useAdminUserSelection: jest.fn(),
}));

jest.mock("@/components/admin/admin-user-combobox", () => ({
  AdminUserCombobox: () => <div data-testid="admin-user-combobox" />,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const financesViewSpy = jest.fn();

jest.mock("@/components/finances/FinancesView", () => ({
  FinancesView: (props: Record<string, unknown>) => {
    financesViewSpy(props);
    return <div data-testid="finances-view" />;
  },
}));

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="loading-skeleton" />,
}));

const mockUseAdminFinancesHooks = useAdminFinancesHooks as jest.Mock;
const mockUseAdminUserSelection = useAdminUserSelection as jest.Mock;

describe("AdminFinancasPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAdminFinancesHooks.mockReturnValue({});
  });

  it("keeps finance panels hidden while URL hydration is pending and renders them after selection is ready", () => {
    mockUseAdminUserSelection.mockReturnValue({
      users: [],
      visibleUsers: [],
      selectedUserId: "user-1",
      selectedUser: undefined,
      searchValue: "",
      setSearchValue: jest.fn(),
      setSelectedUserId: jest.fn(),
      isInitialLoading: false,
      isHydratingSelectedUser: true,
      isSearchingUsers: false,
      initialLoadError: null,
      searchError: null,
      invalidUrlUserMessage: undefined,
      isSelectionReady: false,
    });

    const { rerender } = render(<AdminFinancasPage />);

    expect(screen.queryByTestId("finances-view")).not.toBeInTheDocument();
    expect(mockUseAdminFinancesHooks).toHaveBeenCalledWith("user-1", undefined);

    mockUseAdminUserSelection.mockReturnValue({
      users: [legacyUserSelection()],
      visibleUsers: [legacyUserSelection()],
      selectedUserId: "user-1",
      selectedUser: legacyUserSelection(),
      searchValue: "",
      setSearchValue: jest.fn(),
      setSelectedUserId: jest.fn(),
      isInitialLoading: false,
      isHydratingSelectedUser: false,
      isSearchingUsers: false,
      initialLoadError: null,
      searchError: null,
      invalidUrlUserMessage: undefined,
      isSelectionReady: true,
    });

    rerender(<AdminFinancasPage />);

    expect(mockUseAdminFinancesHooks).toHaveBeenLastCalledWith("user-1", 15);
    expect(screen.getByTestId("finances-view")).toBeInTheDocument();
    expect(financesViewSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        hooks: {},
        monthStartDay: 15,
      })
    );
  });
});

function legacyUserSelection() {
  return {
    id: "user-1",
    email: "legacy@example.com",
    name: "Legacy",
    monthStartDay: 15,
  };
}
