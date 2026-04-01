import { resolveNativeSignInResult } from "../native-sign-in";

describe("native sign-in result resolver", () => {
  it("returns success when session id and setActive exist", () => {
    expect(
      resolveNativeSignInResult({
        createdSessionId: "sess_123",
        hasSetActive: true,
        authSessionType: "success",
      })
    ).toBe("success");
  });

  it("returns cancelled when auth session is cancelled", () => {
    expect(
      resolveNativeSignInResult({
        createdSessionId: null,
        hasSetActive: false,
        authSessionType: "cancel",
      })
    ).toBe("cancelled");
  });

  it("returns failed for incomplete auth response", () => {
    expect(
      resolveNativeSignInResult({
        createdSessionId: null,
        hasSetActive: false,
        authSessionType: "success",
      })
    ).toBe("failed");
  });
});
