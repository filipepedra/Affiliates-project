import { renderHook, waitFor } from "@testing-library/react";
import {
  getUserChatToolDebugModeForHostname,
  useUserChatToolDebugMode,
} from "./use-user-chat-tool-debug-mode";

describe("useUserChatToolDebugMode", () => {
  it("maps local hostnames to full debug mode", () => {
    expect(getUserChatToolDebugModeForHostname("localhost")).toBe("full");
    expect(getUserChatToolDebugModeForHostname("127.0.0.1")).toBe("full");
  });

  it("maps non-local or missing hostnames to summary mode", () => {
    expect(getUserChatToolDebugModeForHostname("app.teller.com.br")).toBe(
      "summary"
    );
    expect(getUserChatToolDebugModeForHostname(undefined)).toBe("summary");
  });

  it("starts from a safe supported mode and resolves the browser hostname mode", async () => {
    const { result } = renderHook(() => useUserChatToolDebugMode());

    expect(["summary", "full"]).toContain(result.current);

    await waitFor(() =>
      expect(result.current).toBe(
        getUserChatToolDebugModeForHostname(window.location.hostname)
      )
    );
  });
});
