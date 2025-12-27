import "@testing-library/jest-dom";
import { render, screen, fireEvent } from "@testing-library/react";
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
});
