import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import NotificationsPage from "./page";

const pushMock = jest.fn();
const settingsMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="layout">{children}</div>
  ),
}));

jest.mock("@/components/title-header", () => ({
  TitleHeader: ({
    titleText,
    backButtonFunction,
  }: {
    titleText: string;
    backButtonFunction?: () => void;
  }) => (
    <div>
      <h1>{titleText}</h1>
      {backButtonFunction ? (
        <button type="button" onClick={backButtonFunction}>
          Voltar
        </button>
      ) : null}
    </div>
  ),
}));

jest.mock("@/components/whatsapp-notification-settings", () => ({
  WhatsAppNotificationSettings: (props: unknown) => {
    settingsMock(props);
    return <div data-testid="notification-settings">settings</div>;
  },
}));

describe("NotificationsPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
    settingsMock.mockClear();
  });

  it("renders the notifications page with the expected header and content", () => {
    render(<NotificationsPage />);

    expect(screen.getByTestId("layout")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Notificações" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("notification-settings")).toBeInTheDocument();
  });

  it("navigates back to home from the header button", () => {
    render(<NotificationsPage />);

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

    expect(pushMock).toHaveBeenCalledWith("/");
  });
});
