import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import SignUpPage from "./page";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock("@clerk/nextjs", () => ({
  SignUp: () => <div data-testid="clerk-sign-up" />,
}));

jest.mock("@/components/logo", () => ({
  Logo: () => <div data-testid="logo" />,
}));

describe("SignUpPage", () => {
  it("renders the current Teller auth copy", () => {
    render(<SignUpPage />);

    expect(
      screen.getByRole("heading", {
        name: "O único agente de IA que cuida das suas finanças por você",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Organize seu dinheiro de um jeito simples e natural — sem planilhas, sem esforço e com resultado de verdade."
      )
    ).toBeInTheDocument();
  });
});
