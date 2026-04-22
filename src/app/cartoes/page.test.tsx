const redirectMock = jest.fn();

jest.mock("next/navigation", () => ({
  redirect: (href: string) => redirectMock(href),
}));

import CartoesPage from "./page";

describe("CartoesPage", () => {
  beforeEach(() => {
    redirectMock.mockClear();
  });

  it("redirects /cartoes to /credit-cards", () => {
    CartoesPage();

    expect(redirectMock).toHaveBeenCalledWith("/credit-cards");
  });
});
