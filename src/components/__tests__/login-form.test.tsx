import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import type React from "react";
import { LoginForm } from "@/components/login-form";

jest.mock("@clerk/nextjs", () => ({
  useSignIn: () => ({
    signIn: {
      authenticateWithRedirect: jest.fn(),
    },
  }),
}));

jest.mock("next/image", () => ({
  __esModule: true,
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} alt={props.alt ?? ""} />
  ),
}));

describe("LoginForm", () => {
  it("renders the current Teller auth copy", () => {
    render(<LoginForm />);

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
