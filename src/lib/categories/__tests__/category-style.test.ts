import {
  ArrowULeftDown,
  ForkKnife,
  GridNine,
  HandArrowDown,
  HandArrowUp,
} from "@phosphor-icons/react";
import {
  getCategoryColors,
  getCategoryIcon,
} from "@/lib/categories/category-style";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";
import { isValidExpenseCategory } from "@/lib/constants/expense-categories";
import { isValidIncomeCategory } from "@/lib/constants/income-categories";

describe("category-style", () => {
  it("returns transfer icon based on category type", () => {
    expect(getCategoryIcon("Transferências", "expenses")).toBe(HandArrowUp);
    expect(getCategoryIcon("Transferências", "income")).toBe(HandArrowDown);
    expect(getCategoryIcon("Estornos e reembolsos")).toBe(ArrowULeftDown);
  });

  it("returns uncategorized and transfer colors with type-specific overrides", () => {
    expect(getCategoryColors("Transferências", "expenses")).toEqual({
      backgroundColor: "#d9d9d9",
      progressColor: "#d9d9d9",
      progressWidth: 12,
    });
    expect(getCategoryColors("Transferências", "income")).toEqual({
      backgroundColor: "#A8B6D3",
      progressColor: "#A8B6D3",
      progressWidth: 38,
    });
    expect(getCategoryColors(UNCATEGORIZED_LABEL, "income")).toEqual({
      backgroundColor: "#A6A6A6",
      progressColor: "#A6A6A6",
      progressWidth: 12,
    });
    expect(getCategoryColors(UNCATEGORIZED_LABEL, "expenses")).toEqual({
      backgroundColor: "#d9d9d9",
      progressColor: "#d9d9d9",
      progressWidth: 12,
    });
  });

  it("falls back safely for unknown categories", () => {
    expect(getCategoryIcon("Categoria inexistente")).toBe(GridNine);
    expect(getCategoryColors("Categoria inexistente")).toEqual({
      backgroundColor: "#d1e4e2",
      progressColor: "#d1e4e2",
      progressWidth: 40,
    });
  });

  it("normalizes legacy display labels before resolving icon and color", () => {
    expect(getCategoryIcon("Café")).toBe(ForkKnife);
    expect(getCategoryColors("Tributos")).toEqual(
      getCategoryColors("Taxas e tributos")
    );
  });

  it("accepts Transferências and Saques in canonical taxonomy validation", () => {
    expect(isValidExpenseCategory("Transferências")).toBe(true);
    expect(isValidExpenseCategory("Saques")).toBe(true);
    expect(isValidIncomeCategory("Transferências")).toBe(true);
  });
});
