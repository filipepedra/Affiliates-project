import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import ReceivePage from "./page";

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

describe("ReceivePage", () => {
  beforeEach(() => {
    pushMock.mockClear();
  });

  it("renders /receive with the expected title, empty state, and CTA", () => {
    render(<ReceivePage />);

    expect(screen.getByTestId("layout")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Receber" })
    ).toBeInTheDocument();
    expect(screen.getByText("Receber Pix")).toBeInTheDocument();
    expect(
      screen.getByText("Receba pagamentos e organize suas cobranças")
    ).toBeInTheDocument();
    const createChargeHeaderButton = screen.getByRole("button", {
      name: "Criar cobrança",
    });
    expect(createChargeHeaderButton).toBeInTheDocument();
    expect(createChargeHeaderButton.querySelector("svg")).toHaveClass(
      "text-black"
    );
    expect(
      screen.getByRole("button", { name: "+ Criar cobrança" })
    ).toBeInTheDocument();
  });

  it("navigates back to home from the header button", () => {
    render(<ReceivePage />);

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

    expect(pushMock).toHaveBeenCalledWith("/");
  });

  it("keeps the fake-door create actions as no-op actions", () => {
    render(<ReceivePage />);

    fireEvent.click(screen.getByRole("button", { name: "Criar cobrança" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Criar cobrança" }));

    expect(pushMock).not.toHaveBeenCalled();
  });
});
