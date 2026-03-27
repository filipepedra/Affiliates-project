import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { CategoryIcon } from "@/components/category-icon";

describe("CategoryIcon", () => {
  it("renders circle with md preset by default", () => {
    render(<CategoryIcon categoryName="Mercado" />);

    const wrapper = screen.getByLabelText("Categoria: Mercado");
    expect(wrapper).toHaveStyle({ width: "32px", height: "32px" });
  });

  it("applies lg preset and custom background color", () => {
    render(
      <CategoryIcon
        categoryName="Mercado"
        size="lg"
        backgroundColor="#123456"
      />
    );

    const wrapper = screen.getByLabelText("Categoria: Mercado");
    expect(wrapper).toHaveStyle({
      width: "36px",
      height: "36px",
      backgroundColor: "rgb(18, 52, 86)",
    });
  });

  it("renders icon only when showCircle is false", () => {
    render(
      <CategoryIcon categoryName="Mercado" size="sm" showCircle={false} />
    );

    const wrapper = screen.getByLabelText("Categoria: Mercado");
    expect(wrapper).not.toHaveStyle({ width: "24px", height: "24px" });
  });
});
