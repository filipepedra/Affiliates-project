import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { EmptyState } from "@/components/empty-state";

describe("EmptyState", () => {
  it("renders title and body text", () => {
    render(
      <EmptyState
        icon={<span data-testid="icon">!</span>}
        titleText="Sem dados"
        bodyText="Nenhum item disponível"
      />
    );

    expect(screen.getByText("Sem dados")).toBeInTheDocument();
    expect(screen.getByText("Nenhum item disponível")).toBeInTheDocument();
    expect(screen.getByTestId("icon")).toBeInTheDocument();
  });

  it("renders CTA when text and handler are provided", () => {
    const handleClick = jest.fn();

    render(
      <EmptyState
        icon={<span data-testid="icon">!</span>}
        titleText="Sem dados"
        bodyText="Nenhum item disponível"
        ctaText="Tentar novamente"
        ctaFunction={handleClick}
      />
    );

    const button = screen.getByRole("button", { name: "Tentar novamente" });
    fireEvent.click(button);

    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("does not render CTA when handler is missing", () => {
    render(
      <EmptyState
        icon={<span data-testid="icon">!</span>}
        titleText="Sem dados"
        bodyText="Nenhum item disponível"
        ctaText="Tentar novamente"
      />
    );

    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).not.toBeInTheDocument();
  });
});
