import "@testing-library/jest-dom";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  getFieldFromErrorMessage,
  ManualTransactionDrawer,
  normalizeAmountInput,
} from "@/components/manual-transaction-drawer";
import { useCreateManualTransaction } from "@/hooks/use-create-manual-transaction";

let lastDrawerRootProps: Record<string, unknown> | null = null;

jest.mock("@/hooks/use-create-manual-transaction", () => ({
  useCreateManualTransaction: jest.fn(),
}));

jest.mock("@/components/ui/drawer", () => ({
  Drawer: ({
    children,
    open,
    ...props
  }: {
    children: React.ReactNode;
    open: boolean;
    [key: string]: unknown;
  }) => {
    lastDrawerRootProps = props;
    return open ? <div>{children}</div> : null;
  },
  DrawerContent: ({
    children,
    stickyFooter,
  }: {
    children: React.ReactNode;
    stickyFooter?: React.ReactNode;
  }) => (
    <div>
      {children}
      {stickyFooter}
    </div>
  ),
  DrawerHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DrawerTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DrawerDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
}));

jest.mock("@/components/ui/select", () => {
  const React = jest.requireActual<typeof import("react")>("react");

  const SelectContext = React.createContext<{
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
  }>({});

  function Select({
    children,
    value,
    onValueChange,
    disabled,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
  }) {
    return (
      <SelectContext.Provider value={{ value, onValueChange, disabled }}>
        <div>{children}</div>
      </SelectContext.Provider>
    );
  }

  function SelectTrigger({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
    const context = React.useContext(SelectContext);
    return (
      <button type="button" disabled={context.disabled} {...props}>
        {children}
      </button>
    );
  }

  function SelectValue({ placeholder }: { placeholder?: string }) {
    const context = React.useContext(SelectContext);
    return <span>{context.value || placeholder}</span>;
  }

  function SelectContent({ children }: { children: React.ReactNode }) {
    return <div>{children}</div>;
  }

  function SelectItem({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) {
    const context = React.useContext(SelectContext);
    return (
      <button
        type="button"
        onClick={() => context.onValueChange?.(value)}
        disabled={context.disabled}
      >
        {children}
      </button>
    );
  }

  return {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
  };
});

const createManualTransactionMock = jest.fn();

function renderDrawer(
  ui?: Partial<React.ComponentProps<typeof ManualTransactionDrawer>>
) {
  return render(
    <ManualTransactionDrawer
      open={ui?.open ?? true}
      onOpenChange={ui?.onOpenChange ?? jest.fn()}
    />
  );
}

function getTodayInputDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

describe("ManualTransactionDrawer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    lastDrawerRootProps = null;
    (useCreateManualTransaction as jest.Mock).mockReturnValue({
      createManualTransaction: createManualTransactionMock,
      isLoading: false,
      error: null,
    });
  });

  it("disables keyboard-driven drawer repositioning", () => {
    renderDrawer();

    expect(lastDrawerRootProps?.repositionInputs).toBe(false);
  });

  it("renders date and amount side by side and localizes the date input", () => {
    renderDrawer();

    expect(screen.getByLabelText("Data").closest(".grid")).toHaveClass(
      "grid-cols-2",
      "gap-4"
    );
    expect(screen.getByLabelText("Data")).toHaveAttribute("lang", "pt-BR");
    expect(screen.getByLabelText("Data")).toHaveClass("min-w-0");
    expect(screen.getByLabelText("Valor")).toHaveClass("min-w-0");
    expect(
      screen.getByLabelText("Data").closest('[class*="pr-1"]')
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Valor").closest('[class*="pl-1"]')
    ).toBeTruthy();
  });

  it("starts with Despesa selected and enables category selection", () => {
    renderDrawer();

    const expenseTab = screen.getByRole("tab", { name: "Despesa" });
    const incomeTab = screen.getByRole("tab", { name: "Receita" });
    expect(expenseTab).toHaveAttribute("aria-selected", "true");
    expect(incomeTab).toHaveAttribute("aria-selected", "false");

    const categoryTrigger = screen
      .getByText("Selecione a categoria")
      .closest("button");
    expect(categoryTrigger).not.toBeDisabled();
  });

  it("clears category when the selected type no longer supports it", async () => {
    renderDrawer();

    fireEvent.click(screen.getByText("Compras"));
    expect(screen.getAllByText("Compras").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("Receita"));

    await waitFor(() => {
      expect(screen.getByText("Selecione a categoria")).toBeInTheDocument();
    });
  });

  it("keeps typed values and shows inline validation errors in Portuguese", async () => {
    renderDrawer();

    fireEvent.click(screen.getByText("Compras"));

    const amountInput = screen.getByLabelText("Valor");
    const dateInput = screen.getByLabelText("Data");
    const descriptionInput = screen.getByLabelText("Descrição");

    fireEvent.change(amountInput, { target: { value: "0" } });
    fireEvent.change(dateInput, { target: { value: "2099-01-01" } });
    fireEvent.change(descriptionInput, { target: { value: "" } });

    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    expect(
      await screen.findByText("Valor deve ser maior que zero")
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Data da transação não pode estar no futuro")
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Descrição é obrigatória")
    ).toBeInTheDocument();

    expect(amountInput).toHaveValue("0,00");
    expect(dateInput).toHaveValue("2099-01-01");
    expect(descriptionInput).toHaveValue("");
    expect(createManualTransactionMock).not.toHaveBeenCalled();
  });

  it("clears validation errors as the user fixes the form after submit", async () => {
    renderDrawer();

    fireEvent.click(screen.getByText("Compras"));

    const amountInput = screen.getByLabelText("Valor");
    fireEvent.change(amountInput, { target: { value: "0" } });

    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    expect(
      await screen.findByText("Valor deve ser maior que zero")
    ).toBeInTheDocument();

    fireEvent.change(amountInput, { target: { value: "10.50" } });

    await waitFor(() => {
      expect(
        screen.queryByText("Valor deve ser maior que zero")
      ).not.toBeInTheDocument();
    });
  });

  it("shows a Portuguese root error when submit fails with a generic exception", async () => {
    createManualTransactionMock.mockRejectedValue(new Error("Network Error"));

    renderDrawer();

    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: "10.50" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: "2025-04-01" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Almoço manual" },
    });
    fireEvent.click(screen.getByText("Compras"));
    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível criar a transação manual. Tente novamente."
    );
    expect(screen.getByText("Adicionar transação manual")).toBeInTheDocument();
  });

  it("maps server category validation errors to the category field and keeps drawer open", async () => {
    createManualTransactionMock.mockRejectedValue(
      new Error("Categoria inválida para despesa")
    );

    renderDrawer();

    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: "10.50" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: "2025-04-01" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Almoço manual" },
    });
    fireEvent.click(screen.getByText("Compras"));
    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    expect(
      await screen.findByText("Categoria inválida para este tipo de transação")
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Adicionar transação manual")).toBeInTheDocument();
  });

  it("submits successfully and shows success state inside drawer", async () => {
    createManualTransactionMock.mockResolvedValue({
      id: "manual-1",
    });

    function Harness() {
      const [open, setOpen] = React.useState(true);

      return (
        <div>
          <button type="button" onClick={() => setOpen(false)}>
            Fechar
          </button>
          <button type="button" onClick={() => setOpen(true)}>
            Reabrir
          </button>
          {open ? (
            <ManualTransactionDrawer open={open} onOpenChange={setOpen} />
          ) : null}
        </div>
      );
    }

    render(<Harness />);

    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: "10.50" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: "2025-04-01" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Almoço manual" },
    });
    fireEvent.click(screen.getByText("Compras"));
    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    await waitFor(() => {
      expect(createManualTransactionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "expense",
          amount: 10.5,
          description: "Almoço manual",
          category: "Compras",
          dateTime: expect.any(String),
        })
      );
    });

    expect(screen.getByText("Transação adicionada")).toBeInTheDocument();
    expect(
      screen.getByText("A transação foi adicionada com sucesso.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Adicionar" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await waitFor(() => {
      expect(
        screen.queryByText("Transação adicionada")
      ).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));

    expect(screen.getByLabelText("Valor")).toHaveValue("");
    expect(screen.getByLabelText("Data")).toHaveValue(getTodayInputDate());
    expect(screen.getByLabelText("Descrição")).toHaveValue("");
    expect(screen.getByRole("tab", { name: "Despesa" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  it("serializes the selected date at the local start of day", async () => {
    createManualTransactionMock.mockResolvedValue({
      id: "manual-1",
    });

    renderDrawer();

    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: "10.50" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: "2025-04-01" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Almoço manual" },
    });
    fireEvent.click(screen.getByText("Compras"));
    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    await waitFor(() => {
      expect(createManualTransactionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          dateTime: new Date(2025, 3, 1, 0, 0, 0, 0).toISOString(),
        })
      );
    });
  });

  it("submits an income transaction with an income category", async () => {
    createManualTransactionMock.mockResolvedValue({
      id: "manual-1",
    });

    renderDrawer();

    fireEvent.click(screen.getByRole("tab", { name: "Receita" }));
    fireEvent.change(screen.getByLabelText("Valor"), {
      target: { value: "1500.00" },
    });
    fireEvent.change(screen.getByLabelText("Data"), {
      target: { value: "2025-04-02" },
    });
    fireEvent.change(screen.getByLabelText("Descrição"), {
      target: { value: "Renda extra" },
    });
    fireEvent.click(screen.getByText("Salário e renda"));
    fireEvent.submit(document.getElementById("manual-transaction-form")!);

    await waitFor(() => {
      expect(createManualTransactionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "income",
          category: "Salário e renda",
          amount: 1500,
        })
      );
    });
  });

  it("renders only the save action in sticky footer", () => {
    renderDrawer();

    expect(
      screen.getByRole("button", { name: "Adicionar" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancelar" })
    ).not.toBeInTheDocument();
  });
});

describe("getFieldFromErrorMessage", () => {
  it("maps supported Portuguese prefixes to the expected form fields", () => {
    expect(getFieldFromErrorMessage("Tipo é obrigatório")).toBe("type");
    expect(getFieldFromErrorMessage("Valor deve ser maior que zero")).toBe(
      "amount"
    );
    expect(getFieldFromErrorMessage("Data da transação inválida")).toBe("date");
    expect(getFieldFromErrorMessage("Descrição é obrigatória")).toBe(
      "description"
    );
    expect(getFieldFromErrorMessage("Categoria inválida para despesa")).toBe(
      "category"
    );
  });

  it("returns null for unsupported prefixes and partial matches", () => {
    expect(getFieldFromErrorMessage("Dados inválidos")).toBeNull();
    expect(getFieldFromErrorMessage(" valor inválido")).toBeNull();
  });
});

describe("normalizeAmountInput", () => {
  it("normalizes pt-BR formatted currency strings", () => {
    expect(normalizeAmountInput("1.234,56")).toBe("1234.56");
  });
});
