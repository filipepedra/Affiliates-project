import "@testing-library/jest-dom";

import { render, screen } from "@testing-library/react";
import type React from "react";
import { Layout } from "@/components/layout";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { usePathname } from "next/navigation";

const mockUseSyncJobContext = jest.fn();

jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
}));

jest.mock("@/hooks/use-is-mobile-app", () => ({
  useIsMobileApp: jest.fn(),
}));

jest.mock("@/contexts/sync-job-context", () => ({
  useSyncJobContext: () => mockUseSyncJobContext(),
}));

jest.mock("@/components/logo", () => ({
  Logo: () => <div data-testid="logo">Logo</div>,
}));

jest.mock("@/components/main-nav", () => ({
  MainNav: () => <nav data-testid="main-nav">MainNav</nav>,
}));

jest.mock("@/components/user-nav", () => ({
  UserNav: () => <div data-testid="user-nav">UserNav</div>,
}));

jest.mock("@/components/sync-progress-bar", () => ({
  SyncProgressBar: ({ isVisible }: { isVisible: boolean }) => (
    <div data-testid="sync-progress-bar" data-visible={String(isVisible)} />
  ),
}));

jest.mock("@/components/teller-button", () => ({
  TellerButton: () => <button type="button">Teller</button>,
}));

jest.mock("@/components/mobile-bridge-auth-emitter", () => ({
  MobileBridgeAuthEmitter: () => (
    <div data-testid="mobile-bridge-auth-emitter" />
  ),
}));

jest.mock("@/components/bridge-timeout-guard", () => ({
  BridgeTimeoutGuard: () => <div data-testid="bridge-timeout-guard" />,
}));

jest.mock("@/components/splash-screen", () => ({
  SplashScreen: () => <div data-testid="splash-screen" />,
}));

jest.mock("@/components/network-status", () => ({
  NetworkStatus: () => <div data-testid="network-status" />,
}));

const mockUsePathname = usePathname as jest.MockedFunction<typeof usePathname>;
const mockUseIsMobileApp = useIsMobileApp as jest.MockedFunction<
  typeof useIsMobileApp
>;

function renderLayout(children: React.ReactNode = <div>Page content</div>) {
  return render(<Layout>{children}</Layout>);
}

describe("Layout", () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue("/analysis");
    mockUseIsMobileApp.mockReturnValue(false);
    mockUseSyncJobContext.mockReturnValue({
      status: "RUNNING",
      progressPct: 42,
      step: "accounts-details",
      error: null,
      message: "Sincronizando",
      categorizationPhase: null,
      isVisible: true,
    });
  });

  it("shows the header for desktop/browser routes", () => {
    renderLayout();

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByTestId("main-nav")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("pt-14");
  });

  it("shows the header for PWA or mobile browser routes", () => {
    mockUseIsMobileApp.mockReturnValue(false);
    mockUsePathname.mockReturnValue("/cartoes");

    renderLayout();

    expect(screen.getByRole("banner")).toBeInTheDocument();
  });

  it("shows the header inside the mobile app on the home route", () => {
    mockUseIsMobileApp.mockReturnValue(true);
    mockUsePathname.mockReturnValue("/");

    renderLayout();

    expect(screen.getByRole("banner")).toBeInTheDocument();
  });

  it("hides the header inside the mobile app on non-home routes and offsets main below the sync bar", () => {
    mockUseIsMobileApp.mockReturnValue(true);
    mockUsePathname.mockReturnValue("/analysis");

    renderLayout();

    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByTestId("main-nav")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).not.toHaveClass("py-14");
    expect(screen.getByRole("main")).toHaveClass("pt-16");
    expect(screen.getByRole("button", { name: "Teller" })).toBeInTheDocument();
    expect(screen.getByTestId("sync-progress-bar")).toHaveAttribute(
      "data-visible",
      "true"
    );
  });

  it("applies safe-area-inset-bottom to the TellerButton wrapper and main padding", () => {
    renderLayout();

    const wrapper = screen.getByTestId("teller-button-wrapper");
    expect(wrapper.className).toContain(
      "bottom-[calc(2.5rem+env(safe-area-inset-bottom,0px))]"
    );
    expect(wrapper.className).toContain(
      "md:bottom-[calc(3rem+env(safe-area-inset-bottom,0px))]"
    );

    const main = screen.getByRole("main");
    expect(main.className).toContain(
      "pb-[calc(8rem+env(safe-area-inset-bottom,0px))]"
    );
  });

  it("hides the header inside the mobile app on non-home routes and keeps a small top padding when sync bar is hidden", () => {
    mockUseIsMobileApp.mockReturnValue(true);
    mockUsePathname.mockReturnValue("/analysis");
    mockUseSyncJobContext.mockReturnValue({
      status: "IDLE",
      progressPct: 0,
      step: null,
      error: null,
      message: null,
      categorizationPhase: null,
      isVisible: false,
    });

    renderLayout();

    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("pt-6");
  });
});
