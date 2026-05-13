import "@testing-library/jest-dom";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { LoginForm } from "@/components/login-form";

const mockAuthenticateWithRedirect = jest.fn();

jest.mock("@clerk/nextjs", () => ({
  useSignIn: () => ({
    signIn: {
      authenticateWithRedirect: mockAuthenticateWithRedirect,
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
  beforeEach(() => {
    mockAuthenticateWithRedirect.mockReset();
  });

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

  it.each([
    ["Entrar com Google", "oauth_google"],
    ["Entrar com Apple", "oauth_apple"],
    ["Entrar com Facebook", "oauth_facebook"],
  ])(
    "calls authenticateWithRedirect with correct strategy when tapping %s",
    async (label, strategy) => {
      mockAuthenticateWithRedirect.mockResolvedValue(undefined);
      render(<LoginForm />);

      fireEvent.click(
        screen.getByRole("button", { name: new RegExp(label, "i") })
      );

      await waitFor(() =>
        expect(mockAuthenticateWithRedirect).toHaveBeenCalledWith(
          expect.objectContaining({
            strategy,
            redirectUrl: "/",
            redirectUrlComplete: "/",
          })
        )
      );
    }
  );
});
