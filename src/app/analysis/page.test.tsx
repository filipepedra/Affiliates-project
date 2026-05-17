import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import type React from "react";
import type { Icon, IconProps } from "@phosphor-icons/react";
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
    rightIconButton,
    rightAction,
  }: {
    titleText: string;
    backButtonFunction?: () => void;
    rightIconButton?: {
      ariaLabel: string;
      icon: Icon;
      iconClassName?: string;
      iconSize?: IconProps["size"];
      iconWeight?: IconProps["weight"];
      onClick: () => void;
    };
    rightAction?: React.ReactNode;
  }) => (
    <div>
      <h1>{titleText}</h1>
      {backButtonFunction ? (
        <button type="button" onClick={backButtonFunction}>
          Voltar
        </button>
      ) : null}
      {rightIconButton ? (
        <button
          type="button"
          onClick={rightIconButton.onClick}
          aria-label={rightIconButton.ariaLabel}
        >
          {createElement(rightIconButton.icon, {
            size: rightIconButton.iconSize,
            weight: rightIconButton.iconWeight,
            className: rightIconButton.iconClassName ?? "text-black",
            "aria-hidden": true,
          })}
        </button>
      ) : null}
      {rightAction}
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

jest.mock("@/components/manual-transaction-drawer", () => ({
  ManualTransactionDrawer: ({
    open,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) => <div>{open ? "Drawer aberto" : "Drawer fechado"}</div>,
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

  it("keeps the header action icon black on hover", () => {
    render(<AnalysisPage />);

    const actionIcon = screen
      .getByRole("button", { name: "Adicionar transação" })
      .querySelector("svg");

    expect(actionIcon).toHaveClass("text-black");
    expect(actionIcon).not.toHaveClass("group-hover:text-primary");
  });

  it("opens the manual transaction drawer from the header action", () => {
    render(<AnalysisPage />);

    expect(screen.getByText("Drawer fechado")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Adicionar transação" })
    );

    expect(screen.getByText("Drawer aberto")).toBeInTheDocument();
  });
});
