import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import AccountsPage from "./page";

const pushMock = jest.fn();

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

jest.mock("@/components/finances/FinancesView", () => ({
  AccountsFinancesContent: () => <div>Conteúdo de contas</div>,
}));

describe("AccountsPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
  });

  it("renders /accounts with the expected title and content", () => {
    render(<AccountsPage />);

    expect(screen.getByTestId("layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contas" })).toBeInTheDocument();
    expect(screen.getByText("Conteúdo de contas")).toBeInTheDocument();
  });

  it("navigates back to home from the header button", () => {
    render(<AccountsPage />);

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

    expect(pushMock).toHaveBeenCalledWith("/");
  });
});
