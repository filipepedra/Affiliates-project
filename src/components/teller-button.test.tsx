import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { TellerButton } from "./teller-button";
import { toast } from "@/hooks/use-toast";

const mockUseCurrentUser = jest.fn();
const mockDrawer = jest.fn();

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => <img alt="" {...props} />,
}));

jest.mock("@/hooks/use-current-user", () => ({
  useCurrentUser: () => mockUseCurrentUser(),
}));

jest.mock("@/hooks/use-toast", () => ({
  toast: jest.fn(),
}));

jest.mock("@/components/chat-interface", () => ({
  ChatInterface: () => <div data-testid="chat-interface">Chat Interface</div>,
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: (props: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
  }) => {
    mockDrawer(props);
    return <div>{props.children}</div>;
  },
  DrawerContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

describe("TellerButton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows default toast for non-admin users", () => {
    mockUseCurrentUser.mockReturnValue({
      user: {
        accessLevel: "USER",
      },
    });

    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));

    expect(toast).toHaveBeenCalledWith({
      title: "Em breve",
      description: "Esta funcionalidade estará disponível em breve!",
      duration: 3000,
      variant: "default",
    });
  });

  it("opens drawer for admin users and does not show toast", async () => {
    mockUseCurrentUser.mockReturnValue({
      user: {
        accessLevel: "ADMIN",
      },
    });

    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));

    await waitFor(() => {
      const lastCall = mockDrawer.mock.calls.at(-1)?.[0];
      expect(lastCall?.open).toBe(true);
    });
    expect(toast).not.toHaveBeenCalled();
  });
});
