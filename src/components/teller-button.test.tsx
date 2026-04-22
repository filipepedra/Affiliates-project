import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { TellerButton } from "./teller-button";

const mockDrawer = jest.fn();

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => <img alt="" {...props} />,
}));

jest.mock("@/components/agent-chat-page", () => ({
  AgentChatPage: (props: {
    api: string;
    layout: "drawer" | "page";
    placeholder?: string;
  }) => (
    <div
      data-testid="agent-chat-page"
      data-api={props.api}
      data-layout={props.layout}
      data-placeholder={props.placeholder}
    >
      Agent Chat Page
    </div>
  ),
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

  it("opens drawer for authenticated non-admin users", async () => {
    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));

    await waitFor(() => {
      const lastCall = mockDrawer.mock.calls.at(-1)?.[0];
      expect(lastCall?.open).toBe(true);
    });
    expect(screen.getByTestId("agent-chat-page")).toHaveAttribute(
      "data-layout",
      "drawer"
    );
  });

  it("renders the embedded teller agent surface inside the drawer", () => {
    render(<TellerButton />);

    const embeddedAgent = screen.getByTestId("agent-chat-page");
    expect(embeddedAgent).toHaveAttribute("data-api", "/api/teller-agent");
    expect(embeddedAgent).toHaveAttribute("data-layout", "drawer");
    expect(embeddedAgent).toHaveAttribute(
      "data-placeholder",
      "Pergunte sobre seus dados financeiros..."
    );
  });
});
