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

  it("renders progress bars scaled by 2x when first category percentage is below 50", () => {
    render(
      <CategoryList
        categories={[
          { name: "Café", value: 100, percentage: 40 },
          { name: "Alimentação", value: 200, percentage: 25 },
          { name: "Serviços", value: 300, percentage: 25 },
        ]}
      />
    );

    expect(screen.getByTestId("category-progress-Café")).toHaveStyle({
      width: "80%",
    });
    expect(screen.getByTestId("category-progress-Alimentação")).toHaveStyle({
      width: "50%",
    });
    expect(screen.getByTestId("category-progress-Serviços")).toHaveStyle({
      width: "50%",
    });
  });

  it("renders progress bars without scaling when first category percentage is 50 or above", () => {
    render(
      <CategoryList
        categories={[
          { name: "Outros", value: 150, percentage: 75 },
          { name: "Transferências", value: 50, percentage: 25 },
        ]}
      />
    );

    expect(screen.getByTestId("category-progress-Outros")).toHaveStyle({
      width: "75%",
    });
    expect(screen.getByTestId("category-progress-Transferências")).toHaveStyle({
      width: "25%",
    });
  });

  it("renders progress bars without scaling when first category percentage is exactly 50", () => {
    render(
      <CategoryList
        categories={[
          { name: "Mercado", value: 100, percentage: 50 },
          { name: "Casa", value: 100, percentage: 50 },
        ]}
      />
    );

    expect(screen.getByTestId("category-progress-Mercado")).toHaveStyle({
      width: "50%",
    });
    expect(screen.getByTestId("category-progress-Casa")).toHaveStyle({
      width: "50%",
    });
  });

  it("clamps scaled progress bars at 100%", () => {
    render(
      <CategoryList
        categories={[
          { name: "Café", value: 100, percentage: 40 },
          { name: "Alimentação", value: 200, percentage: 60 },
        ]}
      />
    );

    expect(screen.getByTestId("category-progress-Café")).toHaveStyle({
      width: "80%",
    });
    expect(screen.getByTestId("category-progress-Alimentação")).toHaveStyle({
      width: "100%",
    });
  });
});
