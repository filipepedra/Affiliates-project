import type { Meta, StoryObj } from "@storybook/nextjs";
import { fn } from "storybook/test";
import { CategoryList } from "@/components/category-list";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

const expenseCategories = [
  { name: "Moradia", value: 2394.82, percentage: 30 },
  { name: "Restaurantes e bares", value: 1111.11, percentage: 15 },
  { name: "Mercado", value: 481.57, percentage: 6 },
  { name: "Transporte", value: 401.89, percentage: 5 },
  { name: UNCATEGORIZED_LABEL, value: 159.52, percentage: 2 },
];

const incomeCategories = [
  { name: "Salário e renda", value: 2784.0, percentage: 30 },
  { name: "Rendimentos", value: 983.28, percentage: 14 },
  { name: "Transferências", value: 789.94, percentage: 12 },
  { name: "Cashback e pontos", value: 100.21, percentage: 1 },
  { name: UNCATEGORIZED_LABEL, value: 159.52, percentage: 2 },
];

const meta = {
  title: "Features/CategoryList",
  component: CategoryList,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
  },
  args: {
    onCategoryClick: fn(),
  },
} satisfies Meta<typeof CategoryList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Gastos: Story = {
  args: {
    type: "expenses",
    categories: expenseCategories,
    selectedCategory: null,
  },
};

export const Entradas: Story = {
  args: {
    type: "income",
    categories: incomeCategories,
    selectedCategory: null,
  },
};
