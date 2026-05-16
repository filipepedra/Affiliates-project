import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArrowLeft } from "lucide-react";
import { CircularIconButton } from "@/components/circular-icon-button";

describe("CircularIconButton", () => {
  it("renders a reusable circular icon button", () => {
    render(
      <CircularIconButton aria-label="Voltar">
        <ArrowLeft aria-hidden />
      </CircularIconButton>
    );

    expect(screen.getByRole("button", { name: "Voltar" })).toHaveClass(
      "h-8",
      "w-8",
      "rounded-full",
      "border-border-strong",
      "teller-minimal-shadow",
      "hover:teller-hover-shadow-strong"
    );
  });

  it("forwards click handlers and custom classes", () => {
    const handleClick = jest.fn();

    render(
      <CircularIconButton
        aria-label="Abrir menu"
        className="border-primary"
        onClick={handleClick}
      >
        ⋮
      </CircularIconButton>
    );

    const button = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(button);

    expect(handleClick).toHaveBeenCalledTimes(1);
    expect(button).toHaveClass("border-primary");
  });
});
