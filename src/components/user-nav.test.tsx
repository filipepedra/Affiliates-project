import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { UserNav } from "./user-nav";

const mockPush = jest.fn();
const mockSignOut = jest.fn();
const mockOpenUserProfile = jest.fn();
const mockMonthStartSettings = jest.fn();

jest.mock("@/components/month-start-settings", () => ({
  MonthStartSettings: (props: unknown) => {
    mockMonthStartSettings(props);
    return <div data-testid="month-start-settings">month-start-settings</div>;
  },
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DrawerContent: ({
    children,
    stickyFooter,
  }: {
    children: ReactNode;
    stickyFooter?: ReactNode;
  }) => (
    <div>
      <div>{children}</div>
      <div>{stickyFooter}</div>
    </div>
  ),
}));

jest.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick?: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  DropdownMenuLabel: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr />,
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebLogoutIntent: jest.fn(),
}));

jest.mock("@clerk/nextjs", () => ({
  useUser: () => ({
    isLoaded: true,
    user: {
      imageUrl: "https://example.com/avatar.png",
      fullName: "User Test",
      firstName: "User",
      emailAddresses: [{ emailAddress: "user@example.com" }],
      primaryEmailAddress: { emailAddress: "user@example.com" },
    },
  }),
  useClerk: () => ({
    signOut: mockSignOut,
    openUserProfile: mockOpenUserProfile,
  }),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

describe("UserNav settings drawers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("navigates to notifications and mounts month-start only after opening its drawer", () => {
    render(<UserNav />);

    expect(
      screen.queryByTestId("month-start-settings")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Notificações/i }));
    expect(mockPush).toHaveBeenCalledWith("/notifications");
    expect(
      screen.queryByRole("button", { name: /Dividir gastos/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Início do mês/i }));
    expect(screen.getByTestId("month-start-settings")).toBeInTheDocument();
    expect(mockMonthStartSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        showSaveButton: false,
      })
    );
  });

  it("routes 'Gerenciar conta' to the dedicated /gerenciar-conta page", () => {
    render(<UserNav />);

    fireEvent.click(screen.getByRole("button", { name: /Gerenciar conta/i }));

    expect(mockPush).toHaveBeenCalledWith("/gerenciar-conta");
    expect(mockOpenUserProfile).not.toHaveBeenCalled();
  });
});
