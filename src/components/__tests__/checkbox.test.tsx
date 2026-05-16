import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Checkbox } from "@/components/ui/checkbox";

describe("Checkbox", () => {
  it("uses a neutral border when unchecked", () => {
    render(<Checkbox aria-label="Selecionar item" />);

    expect(
      screen.getByRole("checkbox", { name: "Selecionar item" })
    ).toHaveClass(
      "border-border-strong",
      "bg-white",
      "data-[state=checked]:border-primary"
    );
  });

  it("renders the checked state indicator", () => {
    const { container } = render(
      <Checkbox aria-label="Selecionar item" defaultChecked />
    );

    const checkbox = screen.getByRole("checkbox", { name: "Selecionar item" });
    expect(checkbox).toHaveAttribute("data-state", "checked");
    expect(container.querySelector("svg")).toBeInTheDocument();
  });
});
