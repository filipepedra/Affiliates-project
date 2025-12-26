import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { BoxButton } from "@/components/box-button";

describe("BoxButton", () => {
  it("renders title, icon, and chevron label", () => {
    render(
      <BoxButton
        icon={<span data-testid="icon">+</span>}
        titleText="Nova divisão"
      />
    );

    expect(screen.getByText("Nova divisão")).toBeInTheDocument();
    expect(screen.getByTestId("icon")).toBeInTheDocument();
    expect(screen.getByLabelText("Ver Nova divisão")).toBeInTheDocument();
  });

  it("renders secondary text when provided", () => {
    render(
      <BoxButton
        icon={<span data-testid="icon">+</span>}
        titleText="Nova divisão"
        secondaryText="Detalhes adicionais"
      />
    );

    expect(screen.getByText("Detalhes adicionais")).toBeInTheDocument();
  });

  it("does not render secondary text when omitted", () => {
    render(
      <BoxButton
        icon={<span data-testid="icon">+</span>}
        titleText="Nova divisão"
      />
    );

    expect(
      screen.queryByText("Detalhes adicionais")
    ).not.toBeInTheDocument();
  });
});
