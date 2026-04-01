/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MobileBridgePage from "./page";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth, useSignIn } from "@clerk/nextjs";
import {
  emitWebBridgeResult,
  emitWebLogoutIntent,
} from "@/lib/mobile-bridge-events";

jest.mock("next/navigation", () => ({
  useSearchParams: jest.fn(),
  useRouter: jest.fn(),
}));

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
  useSignIn: jest.fn(),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebBridgeResult: jest.fn(),
  emitWebLogoutIntent: jest.fn(),
}));

describe("MobileBridgePage", () => {
  const replace = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ replace });
    (useAuth as jest.Mock).mockReturnValue({
      isSignedIn: false,
    });
  });

  it("emits failed result when ticket is missing", async () => {
    const params = new URLSearchParams("");
    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: null,
      isLoaded: false,
      setActive: null,
    });

    render(<MobileBridgePage />);

    expect(
      await screen.findByText("Token invalido. Tente novamente.")
    ).toBeInTheDocument();
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "ticket_missing",
      handshakeId: undefined,
    });
  });

  it("emits success and redirects when ticket sign-in completes", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-1");
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_1",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    render(<MobileBridgePage />);

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        strategy: "ticket",
        ticket: "t1",
      });
    });
    await waitFor(() => {
      expect(emitWebBridgeResult).toHaveBeenCalledWith({
        status: "success",
        handshakeId: "hs-1",
      });
    });
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("shows recovery actions and emits retry/reauth requests after bridge failure", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-2");
    const create = jest.fn().mockRejectedValue(new Error("ticket expired"));

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive: jest.fn(),
    });
    (emitWebBridgeResult as jest.Mock).mockReturnValue(true);

    render(<MobileBridgePage />);

    expect(
      await screen.findByText("Nao foi possivel autenticar. Tente novamente.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sincronizar sessao" }));
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "retry_requested",
      handshakeId: "hs-2",
    });

    fireEvent.click(screen.getByRole("button", { name: "Entrar novamente" }));
    expect(emitWebLogoutIntent).toHaveBeenCalledWith("user");
    expect(emitWebBridgeResult).toHaveBeenCalledWith({
      status: "failed",
      reasonCode: "reauth_requested",
      handshakeId: "hs-2",
    });
  });

  it("does not consume the same ticket twice when rendered again", async () => {
    const params = new URLSearchParams("ticket=t1&handshakeId=hs-3");
    const create = jest.fn().mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_2",
    });
    const setActive = jest.fn().mockResolvedValue(undefined);

    (useSearchParams as jest.Mock).mockReturnValue({
      get: (key: string) => params.get(key),
    });
    (useSignIn as jest.Mock).mockReturnValue({
      signIn: { create },
      isLoaded: true,
      setActive,
    });

    const rendered = render(<MobileBridgePage />);
    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });

    rendered.rerender(<MobileBridgePage />);
    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
  });
});
