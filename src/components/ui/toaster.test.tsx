import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import type React from "react";
import { Toaster } from "@/components/ui/toaster";

type MockToast = {
  id: string;
  open?: boolean;
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: "default" | "destructive" | "success";
};

let mockToasts: MockToast[] = [];

jest.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toasts: mockToasts }),
}));

describe("Toaster", () => {
  beforeEach(() => {
    mockToasts = [];
  });

  it("renders variant-specific icon semantics", () => {
    mockToasts = [
      {
        id: "toast-success",
        open: true,
        title: "Sucesso",
        description: "Descrição sucesso",
        variant: "success",
      },
      {
        id: "toast-destructive",
        open: true,
        title: "Erro",
        description: "Descrição erro",
        variant: "destructive",
      },
      {
        id: "toast-default",
        open: true,
        title: "Info",
        description: "Descrição info",
        variant: "default",
      },
    ];

    render(<Toaster />);

    expect(screen.getByTestId("toast-icon-success")).toHaveClass(
      "text-emerald-600"
    );
    expect(screen.getByTestId("toast-icon-destructive")).toHaveClass(
      "text-red-600"
    );
    expect(screen.getByTestId("toast-icon-default")).toHaveClass(
      "text-zinc-500"
    );
  });

  it("uses compact single-line layout when description is missing", () => {
    mockToasts = [
      {
        id: "toast-compact",
        open: true,
        title: "Somente título",
        variant: "default",
      },
    ];

    render(<Toaster />);

    expect(screen.getByText("Somente título")).toBeInTheDocument();
    expect(screen.queryByText("Descrição ausente")).not.toBeInTheDocument();

    const titleContainer = screen.getByText("Somente título").closest("div");
    const layoutContainer = titleContainer?.parentElement?.parentElement;
    expect(layoutContainer).toHaveClass("items-center");
  });

  it("keeps close button hidden for all variants", () => {
    mockToasts = [
      {
        id: "toast-1",
        open: true,
        title: "Toast 1",
        description: "Descrição 1",
        variant: "success",
      },
      {
        id: "toast-2",
        open: true,
        title: "Toast 2",
        description: "Descrição 2",
        variant: "destructive",
      },
    ];

    const { container } = render(<Toaster />);
    const closeButtons = container.querySelectorAll("[toast-close]");

    expect(closeButtons.length).toBeGreaterThan(0);
    closeButtons.forEach(button => {
      expect(button).toHaveClass("hidden");
    });
  });

  it("does not enforce a fixed max width on toast root", () => {
    mockToasts = [
      {
        id: "toast-width",
        open: true,
        title: "Toast sem largura fixa",
        description: "Descrição",
        variant: "default",
      },
    ];

    render(<Toaster />);

    const toastTitle = screen.getByText("Toast sem largura fixa");
    const toastRoot = toastTitle.closest("[data-state='open']");

    expect(toastRoot).toBeInTheDocument();
    expect(toastRoot).not.toHaveClass("max-w-[360px]");
  });
});
