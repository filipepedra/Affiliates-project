import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Checkbox } from "@/components/ui/checkbox";

describe("Checkbox", () => {
  it("uses a neutral border when unchecked", () => {
    render(<Checkbox aria-label="Selecionar item" />);

    expect(screen.getByRole("checkbox", { name: "Selecionar item" })).toHaveClass(
      "border-border-strong",
      "bg-white",
      "data-[state=checked]:border-primary"
    );
  });
});
