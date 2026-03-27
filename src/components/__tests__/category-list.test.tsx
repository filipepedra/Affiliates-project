import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { CategoryList } from "@/components/category-list";

describe("CategoryList", () => {
  it("renders categories exactly as received without aggregating or sorting", () => {
    render(
      <CategoryList
        categories={[
          { name: "Café", value: 10, percentage: 10 },
          { name: "Alimentação", value: 20, percentage: 20 },
          { name: "Serviços", value: 5, percentage: 5 },
        ]}
      />
    );

    const labels = screen
      .getAllByText(/Café|Alimentação|Serviços/)
      .map(node => node.textContent);

    expect(labels).toEqual(["Café", "Alimentação", "Serviços"]);
  });

  it("returns null when list is empty", () => {
    const { container } = render(<CategoryList categories={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("calls onCategoryClick with the received category name", () => {
    const onCategoryClick = jest.fn();
    render(
      <CategoryList
        categories={[{ name: "Café", value: 10, percentage: 10 }]}
        onCategoryClick={onCategoryClick}
      />
    );

    fireEvent.click(screen.getByText("Café"));

    expect(onCategoryClick).toHaveBeenCalledWith("Café");
  });
});
