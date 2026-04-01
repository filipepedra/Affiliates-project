import { render } from "@testing-library/react";
import { useAuth } from "@clerk/nextjs";
import { MobileBridgeAuthEmitter } from "./mobile-bridge-auth-emitter";
import { emitWebAuthState, emitWebReady } from "@/lib/mobile-bridge-events";

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebReady: jest.fn(),
  emitWebAuthState: jest.fn(),
}));

describe("MobileBridgeAuthEmitter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("emits web.ready on mount and auth state when loaded", () => {
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
    });

    render(<MobileBridgeAuthEmitter />);

    expect(emitWebReady).toHaveBeenCalledWith("/");
    expect(emitWebAuthState).toHaveBeenCalledWith(true);
  });

  it("does not emit auth state before clerk loads", () => {
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
    });

    render(<MobileBridgeAuthEmitter />);

    expect(emitWebReady).toHaveBeenCalled();
    expect(emitWebAuthState).not.toHaveBeenCalled();
  });
});
