const redirectMock = jest.fn();

jest.mock("next/navigation", () => ({
  redirect: (href: string) => redirectMock(href),
}));

import FinancasPage from "./page";

describe("FinancasPage", () => {
  beforeEach(() => {
    redirectMock.mockClear();
  });

  it("redirects /financas to /analysis", () => {
    FinancasPage();

    expect(redirectMock).toHaveBeenCalledWith("/analysis");
  });
});
