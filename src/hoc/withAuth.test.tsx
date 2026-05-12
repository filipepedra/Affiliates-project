import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import { withAuth } from "./withAuth";

const mockUseUser = jest.fn();
const replaceMock = jest.fn();
const mockUsePathname = jest.fn<string, []>();

jest.mock("@clerk/nextjs", () => ({
  useUser: () => mockUseUser(),
}));

const routerMock = { replace: replaceMock };

jest.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  usePathname: () => mockUsePathname(),
}));

jest.mock("@/components/home-loading-skeleton", () => ({
  HomeLoadingSkeleton: () => <div data-testid="home-loading-skeleton" />,
}));

describe("withAuth", () => {
  beforeEach(() => {
    mockUseUser.mockReset();
    replaceMock.mockClear();
    mockUsePathname.mockReset();
    mockUsePathname.mockReturnValue("/");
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
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("redirects to /sign-up with encoded redirectUrl when not authenticated on a protected route", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/foo");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/sign-up?redirectUrl=%2Ffoo");
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-loading-skeleton")).toBeInTheDocument();
  });

  it("does not echo query strings into the redirectUrl (PII/open-redirect safety)", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/foo");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledWith("/sign-up?redirectUrl=%2Ffoo");
  });

  it("redirects to /sign-up without redirectUrl when already on a sign-up route", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/sign-up");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/sign-up");
  });

  it("redirects to /sign-up without redirectUrl when on a nested sign-up route", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/sign-up/verify");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledWith("/sign-up");
  });

  it("redirects to /sign-up without redirectUrl when pathname is null", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue(null as unknown as string);
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledWith("/sign-up");
  });

  it("redirects to /sign-up without redirectUrl when pathname is protocol-relative", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("//evil.example");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledWith("/sign-up");
  });

  it("redirects to /sign-up without redirectUrl when already on a sign-in route", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/sign-in");
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(replaceMock).toHaveBeenCalledWith("/sign-up");
  });

  it("does not redirect again on rerender with the same state", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/foo");
    const Protected = withAuth(() => <div>Protected content</div>);

    const { rerender } = render(<Protected />);
    rerender(<Protected />);
    rerender(<Protected />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
  });

  it("renders the wrapped component and does not redirect when authenticated", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: true });
    const Protected = withAuth(() => <div>Protected content</div>);

    render(<Protected />);

    expect(screen.getByText("Protected content")).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("redirects exactly once after Clerk transitions from loading to signed-out", () => {
    mockUseUser.mockReturnValue({ isLoaded: false, isSignedIn: false });
    mockUsePathname.mockReturnValue("/foo");
    const Protected = withAuth(() => <div>Protected content</div>);

    const { rerender } = render(<Protected />);
    expect(replaceMock).not.toHaveBeenCalled();

    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    rerender(<Protected />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/sign-up?redirectUrl=%2Ffoo");
  });

  it("does not redirect when transitioning signed-out to signed-in mid-mount", () => {
    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    mockUsePathname.mockReturnValue("/foo");
    const Protected = withAuth(() => <div>Protected content</div>);

    const { rerender } = render(<Protected />);
    expect(replaceMock).toHaveBeenCalledTimes(1);

    mockUseUser.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<Protected />);

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Protected content")).toBeInTheDocument();
  });
});
