import { emitWebOpenFinanceConsentStart } from "@/lib/mobile-bridge-events";
import { redirectToOpenFinance } from "./bank-connection-redirect";

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebOpenFinanceConsentStart: jest.fn(),
}));

const mockedEmitWebOpenFinanceConsentStart =
  emitWebOpenFinanceConsentStart as jest.MockedFunction<
    typeof emitWebOpenFinanceConsentStart
  >;

describe("redirectToOpenFinance", () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it("emits consent-start bridge event in ReactNativeWebView context", () => {
    mockedEmitWebOpenFinanceConsentStart.mockReturnValue(true);

    redirectToOpenFinance({
      authorizationUrl:
        "https://consent.example.com/authorize?state=state-123&foo=bar",
      consentId: "consent-1",
    });

    expect(mockedEmitWebOpenFinanceConsentStart).toHaveBeenCalledWith({
      authorizationUrl:
        "https://consent.example.com/authorize?state=state-123&foo=bar",
      correlation: {
        consentId: "consent-1",
        state: "state-123",
        callbackPath: "/nova-conexao/callback",
      },
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("falls back to window.location.assign when bridge event is unavailable", () => {
    mockedEmitWebOpenFinanceConsentStart.mockReturnValue(false);

    redirectToOpenFinance({
      authorizationUrl: "https://consent.example.com/authorize?state=state-456",
      consentId: "consent-2",
    });

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(String(consoleErrorSpy.mock.calls[0]?.[0])).toContain(
      "Not implemented: navigation"
    );
  });
});
