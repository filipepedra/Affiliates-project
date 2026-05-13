import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { TellerButton } from "./teller-button";

const mockDrawer = jest.fn();

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt="" {...props} />
  ),
}));

jest.mock("@/components/agent-chat-page", () => ({
  AgentChatPage: (props: {
    api: string;
    isOpen?: boolean;
    placeholder?: string;
  }) => (
    <div
      data-testid="agent-chat-page"
      data-api={props.api}
      data-open={String(props.isOpen)}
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

const latestDrawerProps = () =>
  mockDrawer.mock.calls.at(-1)?.[0] as
    | { open: boolean; onOpenChange: (open: boolean) => void }
    | undefined;

describe("TellerButton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not mount the embedded teller agent before the first open", () => {
    render(<TellerButton />);

    expect(screen.queryByTestId("agent-chat-page")).not.toBeInTheDocument();
  });

  it("opens drawer for authenticated non-admin users", async () => {
    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));

    await waitFor(() => {
      expect(latestDrawerProps()?.open).toBe(true);
    });
    expect(await screen.findByTestId("agent-chat-page")).toHaveAttribute(
      "data-open",
      "true"
    );
  });

  it("keeps the embedded teller agent mounted after the drawer closes", async () => {
    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));
    expect(await screen.findByTestId("agent-chat-page")).toHaveAttribute(
      "data-open",
      "true"
    );

    act(() => {
      latestDrawerProps()?.onOpenChange(false);
    });

    await waitFor(() => {
      expect(latestDrawerProps()?.open).toBe(false);
    });
    expect(screen.getByTestId("agent-chat-page")).toHaveAttribute(
      "data-open",
      "false"
    );
  });

  it("renders the embedded teller agent surface inside the drawer after opening", async () => {
    render(<TellerButton />);

    fireEvent.click(screen.getByRole("button", { name: "Teller" }));

    const embeddedAgent = await screen.findByTestId("agent-chat-page");
    expect(embeddedAgent).toHaveAttribute("data-api", "/api/teller-agent");
    expect(embeddedAgent).toHaveAttribute(
      "data-placeholder",
      "Fale com a Teller"
    );
  });
});
