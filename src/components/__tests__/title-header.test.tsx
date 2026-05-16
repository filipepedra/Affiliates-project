import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { Plus } from "lucide-react";
import { TitleHeader } from "@/components/title-header";

describe("TitleHeader", () => {
  it("renders title without back button when no handler", () => {
    render(<TitleHeader titleText="Dividir gastos" />);

    expect(screen.getByText("Dividir gastos")).toBeInTheDocument();
    expect(screen.queryByLabelText("Voltar")).not.toBeInTheDocument();
  });

  it("renders back button when handler provided", () => {
    const handleBack = jest.fn();

    render(
      <TitleHeader titleText="Dividir gastos" backButtonFunction={handleBack} />
    );

    const button = screen.getByLabelText("Voltar");
    fireEvent.click(button);

    expect(handleBack).toHaveBeenCalledTimes(1);
  });

  it("renders menu button when handler provided", () => {
    const handleMenu = jest.fn();

    render(
      <TitleHeader
        titleText="Dividir gastos"
        menuButtonFunction={handleMenu}
        menuButtonAriaLabel="Abrir menu do grupo"
      />
    );

    const button = screen.getByLabelText("Abrir menu do grupo");
    fireEvent.click(button);

    expect(handleMenu).toHaveBeenCalledTimes(1);
  });

  it("renders a custom right action when provided", () => {
    const handleAction = jest.fn();

    render(
      <TitleHeader
        titleText="Dividir gastos"
        rightAction={
          <button type="button" onClick={handleAction} aria-label="Adicionar">
            +
          </button>
        }
      />
    );

    const button = screen.getByLabelText("Adicionar");
    fireEvent.click(button);

    expect(handleAction).toHaveBeenCalledTimes(1);
  });

  it("renders a right icon button when provided", () => {
    const handleAction = jest.fn();

    render(
      <TitleHeader
        titleText="Dividir gastos"
        rightIconButton={{
          ariaLabel: "Adicionar transação",
          icon: (
            <Plus
              size={22}
              className="text-black transition group-hover:text-primary"
              aria-hidden
            />
          ),
          onClick: handleAction,
        }}
      />
    );

    const button = screen.getByLabelText("Adicionar transação");
    fireEvent.click(button);

    expect(handleAction).toHaveBeenCalledTimes(1);
  });

  it("reserves only action button width around the shrinkable title track", () => {
    render(
      <TitleHeader
        titleText="Um titulo muito longo que precisa encolher sem invadir os botoes laterais"
        backButtonFunction={() => {}}
        menuButtonFunction={() => {}}
      />
    );

    const heading = screen.getByRole("heading", {
      name: /Um titulo muito longo/,
    });

    expect(heading.parentElement).toHaveClass(
      "grid-cols-[minmax(2rem,max-content)_minmax(0,1fr)_minmax(2rem,max-content)]"
    );
    expect(heading).toHaveClass("w-full", "min-w-0", "truncate", "text-center");
  });
});
