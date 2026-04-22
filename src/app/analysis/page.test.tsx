import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import AnalysisPage from "./page";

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
  AnalysisFinancesContent: () => (
    <div>
      <div role="tablist" aria-label="Análises">
        <button role="tab" aria-selected="true">
          Gastos
        </button>
        <button role="tab" aria-selected="false">
          Receitas
        </button>
        <button role="tab" aria-selected="false">
          Resultado
        </button>
      </div>
      <div>Conteúdo de gastos</div>
    </div>
  ),
}));

describe("AnalysisPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
  });

  it("renders /analysis with fixed header and Gastos selected by default", () => {
    render(<AnalysisPage />);

    expect(screen.getByTestId("layout")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Análises" })
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Gastos" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByRole("tab", { name: "Receitas" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Resultado" })).toBeInTheDocument();
  });

  it("navigates back to home from the header button", () => {
    render(<AnalysisPage />);

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

    expect(pushMock).toHaveBeenCalledWith("/");
  });
});
