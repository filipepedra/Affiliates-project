import "@testing-library/jest-dom";

import { act, render } from "@testing-library/react";
import { NetworkStatus } from "@/components/network-status";
import { FLOATING_BANNER_SAFE_BOTTOM_CLASS } from "@/components/layout-classes";

describe("NetworkStatus", () => {
  const originalOnLine = Object.getOwnPropertyDescriptor(
    window.navigator,
    "onLine"
  );

  afterEach(() => {
    if (originalOnLine) {
      Object.defineProperty(window.navigator, "onLine", originalOnLine);
    }
  });

  it("renders the offline banner with the shared safe-area bottom class", () => {
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      get: () => false,
    });

    const { container } = render(<NetworkStatus />);

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    const banner = container.querySelector("div.fixed");
    expect(banner).not.toBeNull();
    expect(banner?.className).toContain(FLOATING_BANNER_SAFE_BOTTOM_CLASS);
  });
});
