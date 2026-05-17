import "@testing-library/jest-dom";
import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  ArrowLeft,
  FloppyDisk,
  DotsThreeVertical,
} from "@phosphor-icons/react";
import { CircularIconButton } from "@/components/circular-icon-button";

describe("CircularIconButton", () => {
  it("renders a reusable circular phosphor icon button", () => {
    render(<CircularIconButton aria-label="Voltar" icon={ArrowLeft} />);

    expect(screen.getByRole("button", { name: "Voltar" })).toHaveClass(
      "h-8",
      "w-8",
      "rounded-full",
      "border-border-strong",
      "shadow-teller-minimal",
      "hover:shadow-teller-hover-strong"
    );
  });

  it("forwards click handlers and custom classes", () => {
    const handleClick = jest.fn();

    render(
      <CircularIconButton
        aria-label="Abrir menu"
        className="border-primary"
        icon={DotsThreeVertical}
        onClick={handleClick}
      />
    );

    const button = screen.getByRole("button", { name: "Abrir menu" });
    fireEvent.click(button);

    expect(handleClick).toHaveBeenCalledTimes(1);
    expect(button).toHaveClass("border-primary");
  });

  it("forwards refs to the button element", () => {
    const ref = createRef<HTMLButtonElement>();

    render(
      <CircularIconButton ref={ref} aria-label="Voltar" icon={ArrowLeft} />
    );

    expect(ref.current).toBe(screen.getByRole("button", { name: "Voltar" }));
  });

  it("propagates disabled state and supports type overrides", () => {
    render(
      <CircularIconButton
        aria-label="Salvar"
        disabled
        icon={FloppyDisk}
        type="submit"
      />
    );

    const button = screen.getByRole("button", { name: "Salvar" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("type", "submit");
  });
});
