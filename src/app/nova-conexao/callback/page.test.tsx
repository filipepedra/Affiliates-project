import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import * as Sentry from "@sentry/nextjs";
import CallbackPage from "./page";
import {
  attemptMobileDeepLink,
  checkAndMarkWebCallbackProcessed,
  shouldAttemptMobileDeepLink,
} from "@/lib/open-finance/mobile-consent-callback";

const mockPush = jest.fn();
const mockSyncConsentsAsync = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock("@/hooks/use-safe-back", () => ({
  useSafeBack: () => jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

jest.mock("@/components/layout", () => ({
  Layout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
}));

jest.mock("lucide-react", () => ({
  Loader2: () => <span>loader</span>,
  CheckCircle: () => <span>check</span>,
  AlertCircle: () => <span>alert</span>,
}));

jest.mock("@/hooks/use-consents", () => ({
  useConsents: () => ({
    syncConsentsAsync: mockSyncConsentsAsync,
  }),
}));

jest.mock("@/lib/open-finance/mobile-consent-callback", () => ({
  normalizeConsentCallback: jest.requireActual(
    "@/lib/open-finance/mobile-consent-callback"
  ).normalizeConsentCallback,
  extractCallbackSearchParams: jest.requireActual(
    "@/lib/open-finance/mobile-consent-callback"
  ).extractCallbackSearchParams,
  buildMobileResumeUrl: jest.requireActual(
    "@/lib/open-finance/mobile-consent-callback"
  ).buildMobileResumeUrl,
  buildMobileConsentDeepLink: jest.requireActual(
    "@/lib/open-finance/mobile-consent-callback"
  ).buildMobileConsentDeepLink,
  shouldAttemptMobileDeepLink: jest.fn(),
  checkAndMarkWebCallbackProcessed: jest.fn(),
  attemptMobileDeepLink: jest.fn(),
}));

const mockedShouldAttemptMobileDeepLink =
  shouldAttemptMobileDeepLink as jest.MockedFunction<
    typeof shouldAttemptMobileDeepLink
  >;
const mockedCheckAndMarkWebCallbackProcessed =
  checkAndMarkWebCallbackProcessed as jest.MockedFunction<
    typeof checkAndMarkWebCallbackProcessed
  >;
const mockedAttemptMobileDeepLink =
  attemptMobileDeepLink as jest.MockedFunction<typeof attemptMobileDeepLink>;

function setWindowSearch(search: string) {
  window.history.pushState({}, "", `/nova-conexao/callback${search}`);
}

function setWindowHash(hash: string) {
  window.history.pushState({}, "", `/nova-conexao/callback${hash}`);
}

describe("nova-conexao/callback page", () => {
  let consoleInfoSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    consoleInfoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
    mockedShouldAttemptMobileDeepLink.mockReturnValue(false);
    mockedCheckAndMarkWebCallbackProcessed.mockReturnValue({
      isDuplicate: false,
      size: 0,
    });
    mockedAttemptMobileDeepLink.mockResolvedValue(false);
    mockSyncConsentsAsync.mockResolvedValue({ consents: [] });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    consoleInfoSpy.mockRestore();
  });

  it("success resume syncs consents and redirects to /conexoes-bancos", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=success"
    );

    render(<CallbackPage />);

    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("shows cancelled state without triggering sync", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=cancelled"
    );

    render(<CallbackPage />);

    expect(
      await screen.findByText("Autorização cancelada")
    ).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows invalid/expired state fallback with retry guidance", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=invalid_state"
    );

    render(<CallbackPage />);

    expect(
      await screen.findByText("Sessão de autorização inválida")
    ).toBeInTheDocument();
    expect(await screen.findByText("Tentar novamente")).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
  });

  it("shows expired-state fallback with retry guidance", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=expired_state"
    );

    render(<CallbackPage />);

    expect(
      await screen.findByText("Sessão de autorização inválida")
    ).toBeInTheDocument();
    expect(await screen.findByText("Tentar novamente")).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
  });

  it("shows timeout fallback with retry guidance", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=timeout"
    );

    render(<CallbackPage />);

    expect(
      await screen.findByText("Tempo de autorização esgotado")
    ).toBeInTheDocument();
    expect(await screen.findByText("Tentar novamente")).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
  });

  it("shows confirmed success when provider_error sync returns AUTHORISED consent (Celcoin no-status redirect)", async () => {
    // Celcoin may redirect with ?consentId=xxx without a code/status param.
    // Sync returns the consent as AUTHORISED → full success message.
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=provider_error"
    );
    mockSyncConsentsAsync.mockResolvedValueOnce({
      consents: [{ consentId: "consent-1", status: "AUTHORISED" }],
    });

    render(<CallbackPage />);

    expect(
      await screen.findByText("Verificando autorização...")
    ).toBeInTheDocument();
    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("Autorização concluída!")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("shows soft sync success when provider_error sync succeeds but consent is not yet AUTHORISED", async () => {
    // Sync completed but the specific consent is still AWAITING — we redirect
    // without claiming definitive authorization.
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=provider_error"
    );
    mockSyncConsentsAsync.mockResolvedValueOnce({
      consents: [{ consentId: "consent-1", status: "AWAITING_AUTHORIZATION" }],
    });

    render(<CallbackPage />);

    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("Sincronização concluída")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("awaits sync and redirects when provider_error has state-only context (Itaú FAPI no consentId)", async () => {
    // Itaú FAPI sends #code=xxx&state=XYZ without consentId — state alone is
    // enough context to attempt verification. With no consentId, we use the
    // soft copy since we cannot pin to a specific consent.
    setWindowSearch(
      "?mobile_callback_resume=1&state=fapi-state-xyz&outcome=provider_error"
    );
    mockSyncConsentsAsync.mockResolvedValueOnce({ consents: [] });

    render(<CallbackPage />);

    expect(
      await screen.findByText("Verificando autorização...")
    ).toBeInTheDocument();
    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));
    // No consentId → cannot confirm → soft copy
    expect(
      await screen.findByText("Sincronização concluída")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1200);
    });
    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("shows error after sync fails when provider_error has consent context", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=provider_error"
    );
    mockSyncConsentsAsync.mockRejectedValueOnce(new Error("celcoin-down"));

    render(<CallbackPage />);

    // After sync failure, show the error
    expect(
      await screen.findByText("Falha ao concluir autorização")
    ).toBeInTheDocument();
    expect(await screen.findByText("Tentar novamente")).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows provider-error without best-effort sync when no consent context", async () => {
    setWindowSearch("?outcome=provider_error");

    render(<CallbackPage />);

    expect(
      await screen.findByText("Falha ao concluir autorização")
    ).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
  });

  it("resolves FAPI fragment callback as success and syncs (Itaú/BTG flow)", async () => {
    setWindowHash(
      "#code=abc123&id_token=eyJhbGci&state=state-1&consentId=consent-1"
    );

    render(<CallbackPage />);

    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));

    expect(consoleInfoSpy).toHaveBeenCalledWith(
      "[open_finance_consent] callback_received",
      expect.objectContaining({ codeSource: "hash", outcome: "success" })
    );

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("logs codeSource: search for query-string code callbacks", async () => {
    setWindowSearch("?code=abc123&state=state-1&consentId=consent-1");

    render(<CallbackPage />);

    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));

    expect(consoleInfoSpy).toHaveBeenCalledWith(
      "[open_finance_consent] callback_received",
      expect.objectContaining({ codeSource: "search", outcome: "success" })
    );
  });

  it("logs codeSource: none when no code param is present (error outcome)", async () => {
    setWindowSearch("?outcome=provider_error");

    render(<CallbackPage />);

    await waitFor(() =>
      expect(consoleInfoSpy).toHaveBeenCalledWith(
        "[open_finance_consent] callback_received",
        expect.objectContaining({
          codeSource: "none",
          outcome: "provider_error",
        })
      )
    );
  });

  it("dedupes reopened callback key without repeating sync transitions", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=success"
    );
    mockedCheckAndMarkWebCallbackProcessed.mockReturnValue({
      isDuplicate: true,
      size: 1,
    });

    render(<CallbackPage />);

    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    await screen.findByText("Autorização concluída!");

    act(() => {
      jest.runOnlyPendingTimers();
    });

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos")
    );
  });

  it("skips sync when resume flow is marked as deduped", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&deduped=1&consentId=consent-1&state=state-1&outcome=success"
    );
    mockedCheckAndMarkWebCallbackProcessed.mockReturnValue({
      isDuplicate: false,
      size: 0,
    });

    render(<CallbackPage />);

    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    await screen.findByText("Autorização concluída!");

    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("falls back to web completion when deep-link is unavailable", async () => {
    setWindowSearch("?consentId=consent-1&state=state-1&outcome=success");
    mockedShouldAttemptMobileDeepLink.mockReturnValue(true);
    mockedAttemptMobileDeepLink.mockResolvedValue(false);

    render(<CallbackPage />);

    await waitFor(() =>
      expect(mockedAttemptMobileDeepLink).toHaveBeenCalledTimes(1)
    );
    await waitFor(() => expect(mockSyncConsentsAsync).toHaveBeenCalledTimes(1));
  });

  it("stays in deep-link handoff state when app opens successfully", async () => {
    setWindowSearch("?consentId=consent-1&state=state-1&outcome=success");
    mockedShouldAttemptMobileDeepLink.mockReturnValue(true);
    mockedAttemptMobileDeepLink.mockResolvedValue(true);

    render(<CallbackPage />);

    expect(await screen.findByText("Retornando ao app...")).toBeInTheDocument();
    expect(mockSyncConsentsAsync).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("redirects to /conexoes-bancos with success state when sync fails after authorized callback", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=success"
    );
    const syncError = new Error("sync-failed");
    mockSyncConsentsAsync.mockRejectedValueOnce(syncError);

    render(<CallbackPage />);

    // Sync failure after a confirmed authorization is non-fatal — the bank
    // already confirmed the consent; we redirect to /conexoes-bancos so the
    // user doesn't see a false "authorization failed" message.
    expect(
      await screen.findByText("Autorização concluída!")
    ).toBeInTheDocument();

    // Sentry must still capture the sync failure for observability.
    expect(Sentry.captureException).toHaveBeenCalledWith(
      syncError,
      expect.objectContaining({
        tags: expect.objectContaining({
          stage: "resume_failed",
          outcome: "provider_error",
        }),
        extra: expect.objectContaining({
          reason: "sync_consents_failed",
        }),
      })
    );

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("redirects to /conexoes-bancos when sync fails after FAPI hash-fragment callback (Itaú/BTG)", async () => {
    setWindowHash(
      "#code=abc123&id_token=eyJhbGci&state=state-1&consentId=consent-1"
    );
    mockSyncConsentsAsync.mockRejectedValueOnce(
      new Error("celcoin-unavailable")
    );

    render(<CallbackPage />);

    expect(
      await screen.findByText("Autorização concluída!")
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(mockPush).toHaveBeenCalledWith("/conexoes-bancos");
  });

  it("does not navigate after unmount when sync-failure redirect timer fires", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=success"
    );
    mockSyncConsentsAsync.mockRejectedValueOnce(new Error("sync-failed"));

    const { unmount } = render(<CallbackPage />);
    await screen.findByText("Autorização concluída!");
    unmount();

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(mockPush).not.toHaveBeenCalled();
  });

  it("does not navigate after unmount when dedupe success timer fires", async () => {
    setWindowSearch(
      "?mobile_callback_resume=1&consentId=consent-1&state=state-1&outcome=success"
    );
    mockedCheckAndMarkWebCallbackProcessed.mockReturnValue({
      isDuplicate: true,
      size: 1,
    });

    const { unmount } = render(<CallbackPage />);
    await screen.findByText("Autorização concluída!");
    unmount();

    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(mockPush).not.toHaveBeenCalled();
  });
});
