import "@testing-library/jest-dom";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { LoginForm } from "@/components/login-form";

const mockAuthenticateWithRedirect = jest.fn();
const mockUseSignIn = jest.fn<
  { signIn: { authenticateWithRedirect: jest.Mock } | null },
  []
>(() => ({
  signIn: { authenticateWithRedirect: mockAuthenticateWithRedirect },
}));

jest.mock("@clerk/nextjs", () => ({
  useSignIn: () => mockUseSignIn(),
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
    mockUseSignIn.mockReset();
    mockUseSignIn.mockReturnValue({
      signIn: { authenticateWithRedirect: mockAuthenticateWithRedirect },
    });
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
    "calls authenticateWithRedirect with correct strategy when clicking %s",
    async (label, strategy) => {
      mockAuthenticateWithRedirect.mockResolvedValue(undefined);
      render(<LoginForm />);

      fireEvent.click(
        screen.getByRole("button", { name: new RegExp(label, "i") })
      );

      await waitFor(() =>
        expect(mockAuthenticateWithRedirect).toHaveBeenCalled()
      );

      expect(mockAuthenticateWithRedirect).toHaveBeenCalledTimes(1);
      expect(mockAuthenticateWithRedirect).toHaveBeenCalledWith({
        strategy,
        redirectUrl: "/",
        redirectUrlComplete: "/",
      });
    }
  );

  it("logs and does not throw when authenticateWithRedirect rejects", async () => {
    const error = new Error("oauth failed");
    mockAuthenticateWithRedirect.mockRejectedValue(error);
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    render(<LoginForm />);

    fireEvent.click(
      screen.getByRole("button", { name: /Entrar com Google/i })
    );

    await waitFor(() => expect(consoleErrorSpy).toHaveBeenCalled());

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "Error during social login:",
      error
    );

    consoleErrorSpy.mockRestore();
  });

  it("is a no-op when Clerk signIn is not yet available", () => {
    mockUseSignIn.mockReturnValue({ signIn: null });

    render(<LoginForm />);

    fireEvent.click(
      screen.getByRole("button", { name: /Entrar com Google/i })
    );

    expect(mockAuthenticateWithRedirect).not.toHaveBeenCalled();
  });
});
