import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import SignUpPage from "./page";

const mockUseSearchParams = jest.fn<URLSearchParams | null, []>();
const signUpPropsMock = jest.fn<void, [Record<string, unknown>]>();

jest.mock("next/navigation", () => ({
  useSearchParams: () => mockUseSearchParams(),
}));

jest.mock("@clerk/nextjs", () => ({
  SignUp: (props: Record<string, unknown>) => {
    signUpPropsMock(props);
    return <div data-testid="clerk-sign-up" />;
  },
}));

jest.mock("@/components/logo", () => ({
  Logo: () => <div data-testid="logo" />,
}));

function renderWithRedirectUrl(value: string | null) {
  const params = new URLSearchParams();
  if (value !== null) params.set("redirectUrl", value);
  mockUseSearchParams.mockReturnValue(params);
  render(<SignUpPage />);
}

describe("SignUpPage", () => {
  beforeEach(() => {
    mockUseSearchParams.mockReset();
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
    signUpPropsMock.mockReset();
  });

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

  it("defaults forceRedirectUrl to /welcome when no redirectUrl is provided", () => {
    render(<SignUpPage />);

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });

  it("links to /sign-in for users who already have an account", () => {
    render(<SignUpPage />);

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ signInUrl: "/sign-in" })
    );
  });

  it("forwards a valid relative redirectUrl to forceRedirectUrl", () => {
    renderWithRedirectUrl("/foo");

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/foo" })
    );
  });

  it("falls back to /welcome when redirectUrl is protocol-relative", () => {
    renderWithRedirectUrl("//evil.example");

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });

  it("falls back to /welcome when redirectUrl is an absolute URL", () => {
    renderWithRedirectUrl("https://evil.example");

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });

  it("falls back to /welcome when redirectUrl uses a dangerous scheme", () => {
    renderWithRedirectUrl("javascript:alert(1)");

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });

  it("falls back to /welcome when redirectUrl is not a relative path", () => {
    renderWithRedirectUrl("foo");

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });

  it("tolerates a null useSearchParams return", () => {
    mockUseSearchParams.mockReturnValue(null);

    render(<SignUpPage />);

    expect(signUpPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/welcome" })
    );
  });
});
