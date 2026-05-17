import "@testing-library/jest-dom";

import { fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import SendPage from "./page";

const pushMock = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

jest.mock("@/hoc/withAuth", () => ({
  withAuth: (Component: React.ComponentType) => Component,
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="layout">{children}</div>
  ),
}));

jest.mock("@/components/title-header", () => ({
  TitleHeader: ({
    titleText,
    backButtonFunction,
  }: {
    titleText: string;
    backButtonFunction?: () => void;
  }) => (
    <div>
      <h1>{titleText}</h1>
      {backButtonFunction ? (
        <button type="button" onClick={backButtonFunction}>
          Voltar
        </button>
      ) : null}
    </div>
  ),
}));

describe("SendPage", () => {
  beforeEach(() => {
    pushMock.mockClear();
  });

  it("renders /send with the expected title and fake-door options", () => {
    render(<SendPage />);

    expect(screen.getByTestId("layout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Enviar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pix" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Programar Pix" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Pix entre suas contas" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Boleto" })).toBeInTheDocument();
  });

  it("navigates back to home from the header button", () => {
    render(<SendPage />);

    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));

    expect(pushMock).toHaveBeenCalledWith("/");
  });

  it("keeps all fake-door options as no-op actions", () => {
    render(<SendPage />);

    fireEvent.click(screen.getByRole("button", { name: "Pix" }));
    fireEvent.click(screen.getByRole("button", { name: "Programar Pix" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Pix entre suas contas" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Boleto" }));

    expect(pushMock).not.toHaveBeenCalled();
  });
});
