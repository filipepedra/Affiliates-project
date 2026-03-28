import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { CategoryIcon } from "@/components/category-icon";

describe("CategoryIcon", () => {
  it("renders circle with md preset by default", () => {
    const { container } = render(<CategoryIcon categoryName="Mercado" />);

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute("aria-hidden", "true");
    expect(wrapper).toHaveStyle({ width: "32px", height: "32px" });
  });

  it("applies lg preset and custom background color", () => {
    const { container } = render(
      <CategoryIcon
        categoryName="Mercado"
        size="lg"
        backgroundColor="#123456"
      />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveStyle({
      width: "36px",
      height: "36px",
      backgroundColor: "rgb(18, 52, 86)",
    });
  });

  it("renders icon only when showCircle is false", () => {
    const { container } = render(
      <CategoryIcon categoryName="Mercado" size="sm" showCircle={false} />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild?.tagName).toBe("SPAN");
    expect(wrapper).not.toHaveStyle({ backgroundColor: "rgb(146, 176, 234)" });
    expect(wrapper).toHaveStyle({ lineHeight: "0" });
  });

  it("does not expose label-based accessible name", () => {
    render(<CategoryIcon categoryName="Mercado" />);

    expect(
      screen.queryByLabelText("Categoria: Mercado")
    ).not.toBeInTheDocument();
  });
});
