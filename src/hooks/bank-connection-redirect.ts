import { emitWebOpenFinanceConsentStart } from "@/lib/mobile-bridge-events";

type RedirectToOpenFinanceParams = {
  authorizationUrl: string;
  consentId?: string;
};

function parseConsentState(authorizationUrl: string): string | undefined {
  try {
    const parsed = new URL(authorizationUrl);
    return parsed.searchParams.get("state") ?? undefined;
  } catch {
    return undefined;
  }
}

export function redirectToOpenFinance({
  authorizationUrl,
  consentId,
}: RedirectToOpenFinanceParams) {
  const state = parseConsentState(authorizationUrl);
  const didEmitMobileEvent = emitWebOpenFinanceConsentStart({
    authorizationUrl,
    correlation: {
      consentId,
      state,
      callbackPath: "/nova-conexao/callback",
    },
  });

  if (didEmitMobileEvent) {
    return;
  }

  navigateWithWindowAssign(authorizationUrl);
}

export function navigateWithWindowAssign(url: string) {
  window.location.assign(url);
}
