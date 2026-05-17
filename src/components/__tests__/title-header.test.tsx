import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
import { DotsThreeVertical, Plus } from "@phosphor-icons/react";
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
          icon: Plus,
          onClick: handleAction,
        }}
      />
    );

    const button = screen.getByLabelText("Adicionar transação");
    fireEvent.click(button);

    expect(handleAction).toHaveBeenCalledTimes(1);
  });

  it("uses header-specific visual defaults for plus and menu icons", () => {
    render(
      <>
        <TitleHeader
          titleText="Análises"
          rightIconButton={{
            ariaLabel: "Adicionar transação",
            icon: Plus,
            onClick: jest.fn(),
          }}
        />
        <TitleHeader
          titleText="Grupo"
          rightIconButton={{
            ariaLabel: "Abrir ações do grupo",
            icon: DotsThreeVertical,
            onClick: jest.fn(),
          }}
        />
      </>
    );

    const plusIcon = screen
      .getByLabelText("Adicionar transação")
      .querySelector("svg");
    const menuIconPath = screen
      .getByLabelText("Abrir ações do grupo")
      .querySelector("path");

    expect(plusIcon).toHaveAttribute("width", "22");
    expect(plusIcon).toHaveAttribute("height", "22");
    expect(menuIconPath).toHaveAttribute(
      "d",
      expect.stringContaining("M112,60a16,16")
    );
  });

  it("centers the title independently from the side actions", () => {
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
      "relative",
      "flex",
      "justify-between"
    );
    expect(heading).toHaveClass(
      "absolute",
      "left-1/2",
      "max-w-[calc(100%_-_6rem)]",
      "-translate-x-1/2",
      "truncate",
      "text-center"
    );
  });
});
