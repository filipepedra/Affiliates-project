import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import { withAuth } from "./withAuth";

const mockUseUser = jest.fn();
const redirectMock = jest.fn();

jest.mock("@clerk/nextjs", () => ({
  useUser: () => mockUseUser(),
}));

jest.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock("@/components/home-loading-skeleton", () => ({
  HomeLoadingSkeleton: () => <div data-testid="home-loading-skeleton" />,
}));

describe("withAuth", () => {
  beforeEach(() => {
    mockUseUser.mockReset();
    redirectMock.mockClear();
  });

  it("renders the home skeleton while Clerk is loading", () => {
    mockUseUser.mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
    });
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(screen.getByTestId("home-loading-skeleton")).toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});
