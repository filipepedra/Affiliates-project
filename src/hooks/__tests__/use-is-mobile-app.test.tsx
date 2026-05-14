import "@testing-library/jest-dom";

import { render, screen, waitFor } from "@testing-library/react";
import { MobileAppProvider, useIsMobileApp } from "@/hooks/use-is-mobile-app";

function Probe({ values }: { values: boolean[] }) {
  const isMobileApp = useIsMobileApp();
  values.push(isMobileApp);

  return <div data-testid="is-mobile-app">{String(isMobileApp)}</div>;
}

describe("useIsMobileApp", () => {
  beforeEach(() => {
    delete window.ReactNativeWebView;
  });

  afterEach(() => {
    delete window.ReactNativeWebView;
  });

  it("returns false on first render when ReactNativeWebView is absent", () => {
    const values: boolean[] = [];

    render(
      <MobileAppProvider>
        <Probe values={values} />
      </MobileAppProvider>
    );

    expect(values).toEqual([false]);
    expect(screen.getByTestId("is-mobile-app")).toHaveTextContent("false");
  });

  it("returns false on first render and then true after effects when ReactNativeWebView is present", async () => {
    const values: boolean[] = [];
    window.ReactNativeWebView = { postMessage: jest.fn() };

    render(
      <MobileAppProvider>
        <Probe values={values} />
      </MobileAppProvider>
    );

    expect(values[0]).toBe(false);

    await waitFor(() => {
      expect(screen.getByTestId("is-mobile-app")).toHaveTextContent("true");
    });

    expect(values).toContain(true);
  });
});
