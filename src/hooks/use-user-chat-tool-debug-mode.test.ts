import { TextEncoder } from "util";
import { createElement } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import {
  getUserChatToolDebugModeForHostname,
  useUserChatToolDebugMode,
} from "./use-user-chat-tool-debug-mode";

describe("useUserChatToolDebugMode", () => {
  it("maps local hostnames to full debug mode outside production", () => {
    expect(getUserChatToolDebugModeForHostname("localhost")).toBe("full");
    expect(getUserChatToolDebugModeForHostname("127.0.0.1")).toBe("full");
    expect(getUserChatToolDebugModeForHostname("[::1]")).toBe("full");
  });

  it("maps non-local or missing hostnames to summary mode", () => {
    expect(getUserChatToolDebugModeForHostname("app.teller.com.br")).toBe(
      "summary"
    );
    expect(getUserChatToolDebugModeForHostname(undefined)).toBe("summary");
  });

  it("keeps local hostnames in summary mode in production", () => {
    const originalNodeEnv = process.env.NODE_ENV;

    Object.defineProperty(process.env, "NODE_ENV", {
      configurable: true,
      value: "production",
    });

    try {
      expect(getUserChatToolDebugModeForHostname("localhost")).toBe("summary");
    } finally {
      Object.defineProperty(process.env, "NODE_ENV", {
        configurable: true,
        value: originalNodeEnv,
      });
    }
  });

  it("starts from the SSR-safe summary mode", () => {
    Object.defineProperty(globalThis, "TextEncoder", {
      configurable: true,
      value: TextEncoder,
    });
    const { renderToString } =
      jest.requireActual<typeof import("react-dom/server")>("react-dom/server");
    const Probe = () => createElement("span", null, useUserChatToolDebugMode());

    expect(renderToString(createElement(Probe))).toContain(">summary</span>");
  });

  it("resolves the browser hostname mode", async () => {
    const { result } = renderHook(() => useUserChatToolDebugMode());

    await waitFor(() =>
      expect(result.current).toBe(
        getUserChatToolDebugModeForHostname(window.location.hostname)
      )
    );
  });
});
