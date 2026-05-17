import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import type React from "react";
import { ToastAction } from "@/components/ui/toast";
import { Toaster } from "@/components/ui/toaster";

type MockToast = {
  id: string;
  open?: boolean;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  variant?: "default" | "destructive" | "success" | "warning";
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
      {
        id: "toast-warning",
        open: true,
        title: "Aviso",
        description: "Descrição aviso",
        variant: "warning",
      },
    ];

    render(<Toaster />);

    expect(screen.getByTestId("toast-icon-success")).toHaveClass(
      "text-emerald-500"
    );
    expect(screen.getByTestId("toast-icon-destructive")).toHaveClass(
      "text-red-500"
    );
    expect(screen.getByTestId("toast-icon-default")).toHaveClass(
      "text-zinc-500"
    );
    expect(screen.getByTestId("toast-icon-warning")).toHaveClass(
      "text-amber-500"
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

    const layoutContainer = screen.getByTestId("toast-layout-toast-compact");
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

  it("keeps long mobile descriptions wrapped and clamped inside the pill", () => {
    mockToasts = [
      {
        id: "toast-long-description",
        open: true,
        title: "Não foi possível registrar",
        description:
          "O pagamento não pôde ser registrado. O valor da transação excede o saldo pendente para esse membro",
        variant: "destructive",
      },
    ];

    render(<Toaster />);

    const title = screen.getByText("Não foi possível registrar");
    const description = screen.getByText(
      "O pagamento não pôde ser registrado. O valor da transação excede o saldo pendente para esse membro"
    );
    const textColumn = screen.getByTestId("toast-text-toast-long-description");
    const layoutContainer = screen.getByTestId(
      "toast-layout-toast-long-description"
    );
    const iconContainer = screen.getByTestId(
      "toast-icon-destructive"
    ).parentElement;
    const toastRoot = title.closest("[data-state='open']");

    // JSDOM does not perform layout; this guards the browser-facing class contract.
    expect(toastRoot).toHaveClass("min-w-0", "overflow-hidden");
    expect(layoutContainer).toHaveClass("min-w-0");
    expect(iconContainer).toHaveClass("shrink-0");
    expect(textColumn).toHaveClass("min-w-0", "overflow-hidden");
    expect(title).toHaveClass("truncate");
    expect(description).toHaveClass("line-clamp-3", "[overflow-wrap:anywhere]");
  });

  it("keeps the wrapping contract with default toasts and an action slot", () => {
    mockToasts = [
      {
        id: "toast-default-action",
        open: true,
        title: "Atualização disponível",
        description:
          "Uma descrição longa com identificador-super-comprido-sem-espaços-para-validar-quebra-no-mobile",
        action: <ToastAction altText="Abrir">Abrir</ToastAction>,
        variant: "default",
      },
    ];

    render(<Toaster />);

    const description = screen.getByText(
      "Uma descrição longa com identificador-super-comprido-sem-espaços-para-validar-quebra-no-mobile"
    );
    const textColumn = screen.getByTestId("toast-text-toast-default-action");
    const layoutContainer = screen.getByTestId(
      "toast-layout-toast-default-action"
    );

    expect(screen.getByRole("button", { name: "Abrir" })).toBeInTheDocument();
    expect(screen.getByTestId("toast-icon-default").parentElement).toHaveClass(
      "shrink-0"
    );
    expect(layoutContainer).toHaveClass("min-w-0");
    expect(textColumn).toHaveClass("min-w-0", "overflow-hidden");
    expect(description).toHaveClass("line-clamp-3", "[overflow-wrap:anywhere]");
  });
});
