import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { BoxButton } from "@/components/box-button";

describe("BoxButton", () => {
  it("renders a button with its visible content", () => {
    render(
      <BoxButton
        icon={<span data-testid="icon">+</span>}
        titleText="Nova divisão"
      />
    );

    expect(
      screen.getByRole("button", { name: "Nova divisão" })
    ).toBeInTheDocument();
    expect(screen.getByText("Nova divisão")).toBeInTheDocument();
    expect(screen.getByTestId("icon")).toBeInTheDocument();
    expect(screen.queryByLabelText("Ver Nova divisão")).not.toBeInTheDocument();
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

    expect(screen.queryByText("Detalhes adicionais")).not.toBeInTheDocument();
  });

  it("forwards button interactions", () => {
    const onClick = jest.fn();

    render(
      <BoxButton
        icon={<span data-testid="icon">+</span>}
        titleText="Nova divisão"
        onClick={onClick}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Nova divisão" }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("supports link semantics via href", () => {
    render(
      <BoxButton
        href="/split-group/teste"
        icon={<span data-testid="icon">+</span>}
        titleText="Ir para grupo"
      />
    );

    expect(screen.getByRole("link", { name: "Ir para grupo" })).toHaveAttribute(
      "href",
      "/split-group/teste"
    );
  });
});
