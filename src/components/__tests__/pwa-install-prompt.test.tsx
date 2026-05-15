import "@testing-library/jest-dom";

import { act, render } from "@testing-library/react";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { FLOATING_BANNER_SAFE_BOTTOM_CLASS } from "@/components/layout-classes";

describe("PWAInstallPrompt", () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.matchMedia = jest.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  it("renders the install prompt card with the shared safe-area bottom class", () => {
    const { container } = render(<PWAInstallPrompt />);

    act(() => {
      const event = new Event("beforeinstallprompt") as Event & {
        prompt?: () => Promise<void>;
        userChoice?: Promise<{ outcome: string }>;
      };
      event.prompt = () => Promise.resolve();
      event.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(event);
    });

    const card = container.querySelector(".fixed");
    expect(card).not.toBeNull();
    expect(card?.className).toContain(FLOATING_BANNER_SAFE_BOTTOM_CLASS);
  });
});
