"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { AlertCircle, CheckCircle, Loader2 } from "lucide-react";
import { useConsents } from "@/hooks/use-consents";
import * as Sentry from "@sentry/nextjs";
import {
  attemptMobileDeepLink,
  buildMobileConsentDeepLink,
  buildMobileResumeUrl,
  checkAndMarkWebCallbackProcessed,
  extractCallbackSearchParams,
  normalizeConsentCallback,
  shouldAttemptMobileDeepLink,
  type OpenFinanceConsentOutcome,
} from "@/lib/open-finance/mobile-consent-callback";

type CallbackUiStatus = "loading" | "success" | "cancelled" | "failure";
type CallbackUiState = {
  status: CallbackUiStatus;
  title: string;
  message: string;
  showRetryCta: boolean;
};

const SUCCESS_REDIRECT_DELAY_MS = 1200;
const DEDUPE_REDIRECT_DELAY_MS = 400;
const MOBILE_DEEP_LINK_FALLBACK_MS = 900;
const BEST_EFFORT_SYNC_TIMEOUT_MS = 10_000;

const SUCCESS_STATE: CallbackUiState = {
  status: "success",
  title: "Autorização concluída!",
  message: "Conexão bancária autorizada com sucesso!",
  showRetryCta: false,
};

function sanitizeRouteMetadata(): string {
  const searchKeys = Array.from(
    new URLSearchParams(window.location.search).keys()
  );
  const hashKeys = window.location.hash.startsWith("#")
    ? Array.from(new URLSearchParams(window.location.hash.slice(1)).keys())
    : [];
  const allKeys = [...new Set([...searchKeys, ...hashKeys])]
    .filter(Boolean)
    .sort()
    .join(",");

  if (!allKeys) {
    return window.location.pathname;
  }

  return `${window.location.pathname}?keys=${allKeys}`;
}

function captureConsentCallbackError(params: {
  error: unknown;
  stage:
    | "callback_received"
    | "deep_link_opened"
    | "resume_started"
    | "resume_deduped"
    | "resume_completed"
    | "resume_failed";
  outcome: OpenFinanceConsentOutcome | "unknown";
  callbackKeyHash?: string;
  reason: string;
}) {
  Sentry.captureException(params.error, {
    tags: {
      flow: "open_finance_consent",
      channel: "mobile",
      stage: params.stage,
      outcome: params.outcome,
    },
    extra: {
      callbackKeyHash: params.callbackKeyHash ?? "none",
      route: sanitizeRouteMetadata(),
      reason: params.reason,
    },
  });
}

function mapOutcomeToUiState(
  outcome: OpenFinanceConsentOutcome
): CallbackUiState {
  if (outcome === "cancelled") {
    return {
      status: "cancelled",
      title: "Autorização cancelada",
      message: "Você cancelou a autorização. Se quiser, tente novamente.",
      showRetryCta: true,
    };
  }

  if (outcome === "invalid_state" || outcome === "expired_state") {
    return {
      status: "failure",
      title: "Sessão de autorização inválida",
      message:
        "Sua sessão expirou ou ficou inválida. Inicie uma nova tentativa para continuar.",
      showRetryCta: true,
    };
  }

  if (outcome === "timeout") {
    return {
      status: "failure",
      title: "Tempo de autorização esgotado",
      message:
        "Não recebemos a confirmação a tempo. Tente novamente para finalizar a conexão.",
      showRetryCta: true,
    };
  }

  return {
    status: "failure",
    title: "Falha ao concluir autorização",
    message:
      "Não foi possível concluir a autorização com segurança. Tente novamente.",
    showRetryCta: true,
  };
}

function CallbackPage() {
  const router = useRouter();
  const { syncConsentsAsync } = useConsents();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();
  const syncConsentsAsyncRef = useRef(syncConsentsAsync);
  const routerPushRef = useRef(router.push);
  const callbackHandledRef = useRef(false);
  const [uiState, setUiState] = useState<CallbackUiState>({
    status: "loading",
    title: "Processando autorização...",
    message: "Aguarde enquanto processamos sua autorização...",
    showRetryCta: false,
  });

  useEffect(() => {
    syncConsentsAsyncRef.current = syncConsentsAsync;
  }, [syncConsentsAsync]);

  useEffect(() => {
    routerPushRef.current = router.push;
  }, [router.push]);

  useEffect(() => {
    if (callbackHandledRef.current) {
      return;
    }
    callbackHandledRef.current = true;

    let isCancelled = false;
    let redirectHandle: ReturnType<typeof setTimeout> | null = null;

    const handleCallback = async () => {
      localStorage.removeItem("selectedBank");
      // Capture code source BEFORE hash scrub for diagnostic logging.
      // Use URLSearchParams.has() to avoid false positives from params like
      // error_code=, passcode=, etc. that contain "code" as a substring.
      const hashHasCode = window.location.hash.startsWith("#")
        ? new URLSearchParams(window.location.hash.slice(1)).has("code")
        : false;
      const searchHasCode = new URLSearchParams(window.location.search).has(
        "code"
      );
      const codeSource = hashHasCode
        ? "hash"
        : searchHasCode
          ? "search"
          : "none";
      const searchParams = extractCallbackSearchParams({
        search: window.location.search,
        hash: window.location.hash,
      });
      // Scrub fragment from URL immediately after reading — the authorization
      // code and id_token must not persist in browser history or be captured
      // by Sentry/PostHog via window.location.href (FAPI 1.0 Advanced §5.2.2).
      if (window.location.hash) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
      }
      const normalizedCallback = normalizeConsentCallback(searchParams);
      const routeMetadata = sanitizeRouteMetadata();
      const isResumeFlow = searchParams.get("mobile_callback_resume") === "1";
      const isDedupedResume = searchParams.get("deduped") === "1";

      console.info("[open_finance_consent] callback_received", {
        route: routeMetadata,
        outcome: normalizedCallback.outcome,
        callbackKeyHash: normalizedCallback.callbackKeyHash ?? "none",
        codeSource,
      });

      if (
        shouldAttemptMobileDeepLink({
          isResumeFlow,
          userAgent: window.navigator.userAgent,
        })
      ) {
        const resumeUrl = buildMobileResumeUrl({
          currentCallbackUrl: window.location.href,
          outcome: normalizedCallback.outcome,
        });
        const deepLinkUrl = buildMobileConsentDeepLink({
          callback: normalizedCallback,
          resumeUrl,
        });

        console.info("[open_finance_consent] deep_link_opened", {
          route: routeMetadata,
          outcome: normalizedCallback.outcome,
          callbackKeyHash: normalizedCallback.callbackKeyHash ?? "none",
        });
        try {
          const opened = await attemptMobileDeepLink({
            deepLinkUrl,
            fallbackTimeoutMs: MOBILE_DEEP_LINK_FALLBACK_MS,
          });

          if (opened) {
            if (!isCancelled) {
              setUiState({
                status: "loading",
                title: "Retornando ao app...",
                message:
                  "Estamos abrindo o app para finalizar sua conexão com segurança.",
                showRetryCta: false,
              });
            }
            return;
          }
        } catch (error) {
          captureConsentCallbackError({
            error,
            stage: "deep_link_opened",
            outcome: normalizedCallback.outcome,
            callbackKeyHash: normalizedCallback.callbackKeyHash,
            reason: "deep_link_open_failed",
          });
        }
      }

      const dedupeResult = checkAndMarkWebCallbackProcessed({
        callbackKeyHash: normalizedCallback.callbackKeyHash,
      });

      // Diagnostic capture — fires after dedupe so resumed/duplicate callbacks
      // are not double-counted. Keys only, never values (code/id_token are
      // sensitive). TODO: remove after Celcoin callback format is confirmed.
      if (!dedupeResult.isDuplicate) {
        Sentry.captureMessage("open_finance_consent: callback_received", {
          level: "info",
          tags: {
            flow: "open_finance_consent",
            stage: "callback_received",
            outcome: normalizedCallback.outcome,
          },
          extra: {
            codeSource,
            paramKeys: [...searchParams.keys()].sort().join(",") || "(none)",
            callbackKeyHash: normalizedCallback.callbackKeyHash ?? "none",
            route: routeMetadata,
            isResumeFlow,
          },
        });
      }

      if (dedupeResult.isDuplicate) {
        console.info("[open_finance_consent] resume_deduped", {
          route: routeMetadata,
          outcome: normalizedCallback.outcome,
          callbackKeyHash: normalizedCallback.callbackKeyHash ?? "none",
          dedupeSize: dedupeResult.size,
        });
        if (normalizedCallback.outcome === "success") {
          if (!isCancelled) {
            setUiState(SUCCESS_STATE);
            redirectHandle = setTimeout(() => {
              if (!isCancelled) {
                routerPushRef.current("/conexoes-bancos");
              }
            }, DEDUPE_REDIRECT_DELAY_MS);
          }
          return;
        }
      }

      if (
        isResumeFlow &&
        isDedupedResume &&
        normalizedCallback.outcome === "success"
      ) {
        if (!isCancelled) {
          setUiState(SUCCESS_STATE);
          redirectHandle = setTimeout(() => {
            if (!isCancelled) {
              routerPushRef.current("/conexoes-bancos");
            }
          }, DEDUPE_REDIRECT_DELAY_MS);
        }
        return;
      }

      if (normalizedCallback.outcome !== "success") {
        // When the outcome is ambiguous (provider_error) but the user reached
        // the bank (consentId or state is present), Celcoin may have authorised
        // the consent server-side and redirected without a recognisable success
        // signal (e.g. only ?consentId=xxx, no code/status). Await the sync and
        // redirect to success if it completes — showing an error before we know
        // the real status is worse than a brief extra loading screen.
        if (
          normalizedCallback.outcome === "provider_error" &&
          (normalizedCallback.consentId || normalizedCallback.state)
        ) {
          if (!isCancelled) {
            setUiState({
              status: "loading",
              title: "Verificando autorização...",
              message:
                "Aguarde enquanto confirmamos sua autorização com o banco.",
              showRetryCta: false,
            });
          }
          try {
            const syncResult = await Promise.race([
              syncConsentsAsyncRef.current(),
              new Promise<never>((_, reject) =>
                setTimeout(
                  () => reject(new Error("best_effort_sync_timeout")),
                  BEST_EFFORT_SYNC_TIMEOUT_MS
                )
              ),
            ]);
            if (!isCancelled) {
              // Show a definitive success only when we can confirm the specific
              // consent is AUTHORISED. If consentId is absent (pure FAPI state-only
              // flow) or the consent is not yet AUTHORISED, use a softer message so
              // we don't overstate the outcome.
              const confirmedAuthorised = syncResult.consents.some(
                c =>
                  c.status === "AUTHORISED" &&
                  (!normalizedCallback.consentId ||
                    c.consentId === normalizedCallback.consentId)
              );
              setUiState(
                confirmedAuthorised
                  ? SUCCESS_STATE
                  : {
                      status: "success",
                      title: "Sincronização concluída",
                      message: "Redirecionando para suas conexões bancárias...",
                      showRetryCta: false,
                    }
              );
              redirectHandle = setTimeout(() => {
                if (!isCancelled) {
                  routerPushRef.current("/conexoes-bancos");
                }
              }, SUCCESS_REDIRECT_DELAY_MS);
            }
            return;
          } catch (err) {
            Sentry.captureException(err, {
              tags: { flow: "open_finance_consent", stage: "best_effort_sync" },
              level: "warning",
            });
          }
        }
        if (!isCancelled) {
          setUiState(mapOutcomeToUiState(normalizedCallback.outcome));
        }
        return;
      }

      if (!normalizedCallback.callbackKeyHash) {
        captureConsentCallbackError({
          error: new Error("invalid_callback_key"),
          stage: "callback_received",
          outcome: "provider_error",
          reason: "missing_consent_id_or_state",
        });
      }

      try {
        if (!isCancelled) {
          setUiState({
            status: "loading",
            title: "Concluindo conexão...",
            message: "Sincronizando seus consentimentos...",
            showRetryCta: false,
          });
        }
        await syncConsentsAsyncRef.current();
      } catch (error) {
        captureConsentCallbackError({
          error,
          stage: "resume_failed",
          outcome: "provider_error",
          callbackKeyHash: normalizedCallback.callbackKeyHash,
          reason: "sync_consents_failed",
        });
        // The bank confirmed authorization (code was present in the callback URL).
        // A sync failure is a transient infrastructure issue — don't show a false
        // "authorization failed" message to the user. Fall through to the success
        // path below so the user is redirected to /conexoes-bancos; the background
        // sync job will update the consent status when Celcoin's API recovers.
      }

      if (!isCancelled) {
        setUiState(SUCCESS_STATE);
        redirectHandle = setTimeout(() => {
          if (!isCancelled) {
            routerPushRef.current("/conexoes-bancos");
          }
        }, SUCCESS_REDIRECT_DELAY_MS);
      }
    };

    void handleCallback();

    return () => {
      isCancelled = true;
      callbackHandledRef.current = false;
      if (redirectHandle) {
        clearTimeout(redirectHandle);
      }
    };
  }, []);

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader
          titleText="Concluindo conexão"
          backButtonFunction={safeBack}
        />
      )}
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8 pb-0">
            <div className="flex justify-center mb-3">
              {uiState.status === "loading" && (
                <Loader2 className="w-16 h-16 text-primary animate-spin" />
              )}
              {uiState.status === "success" && (
                <CheckCircle className="w-16 h-16 text-green-500" />
              )}
              {(uiState.status === "cancelled" ||
                uiState.status === "failure") && (
                <AlertCircle className="w-16 h-16 text-amber-500" />
              )}
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              {uiState.title}
            </CardTitle>
          </CardHeader>

          <CardContent>
            <div className="text-center">
              <p className="text-muted-foreground">{uiState.message}</p>
            </div>

            {uiState.showRetryCta && (
              <div className="mt-6 flex justify-center">
                <Button onClick={() => router.push("/nova-conexao")}>
                  Tentar novamente
                </Button>
              </div>
            )}

            {uiState.status === "loading" && (
              <div className="text-center">
                <p className="text-sm text-muted-foreground">
                  Aguarde enquanto finalizamos o fluxo...
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default CallbackPage;
