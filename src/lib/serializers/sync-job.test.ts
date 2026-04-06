import { SyncJobStatus } from "@prisma/client";
import { sanitizeSyncJobClientState, sanitizeSyncJobMeta } from "./sync-job";

describe("sync-job serializer", () => {
  it("keeps only allowlisted sync meta fields", () => {
    expect(
      sanitizeSyncJobMeta({
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        degradedAuthorisedZeroResourcesDetected: true,
        degradedAuthorisedZeroResourcesDetectedAt: "2026-04-03T10:00:00.000Z",
        degradedAuthorisedZeroResourcesConsentsCount: 1,
        degradedAuthorisedZeroResourcesResourcesAvailableAccounts: 0,
        degradedAuthorisedZeroResourcesResourcesAvailableCards: 0,
        degradedAuthorisedZeroResourcesAccountsTotalForWork: 0,
        degradedAuthorisedZeroResourcesCreditCardsTotalForWork: 0,
        degradedAuthorisedZeroResourcesConsentIdsSample: ["consent-a"],
        resourcesRefreshFailedCount: 1,
        resourcesReauthorizationRequiredCount: 1,
        resourcesRefreshFailedConsentIdsSample: ["consent-a"],
      })
    ).toEqual({
      failureCode: "AUTHORIZED_CONSENT_ZERO_RESOURCES",
      syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
      degradedAuthorisedZeroResourcesDetectedAt: "2026-04-03T10:00:00.000Z",
      degradedAuthorisedZeroResourcesConsentsCount: 1,
      degradedAuthorisedZeroResourcesResourcesAvailableAccounts: 0,
      degradedAuthorisedZeroResourcesResourcesAvailableCards: 0,
      degradedAuthorisedZeroResourcesAccountsTotalForWork: 0,
      degradedAuthorisedZeroResourcesCreditCardsTotalForWork: 0,
      resourcesRefreshFailedCount: 1,
      resourcesReauthorizationRequiredCount: 1,
    });
  });

  it("returns a reconnect-safe error for reauthorization-required sync failures", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.ERROR,
        message: "Step resources failed: provider payload leaked here",
        meta: { resourcesReauthorizationRequiredCount: 1 },
      })
    ).toEqual({
      message:
        "Sua conexão expirou. Reconecte a instituição para continuar a sincronização.",
      error:
        "Sua conexão expirou. Reconecte a instituição para continuar a sincronização.",
      meta: { resourcesReauthorizationRequiredCount: 1 },
    });
  });

  it("returns a generic safe error for non-reauthorization sync failures", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.ERROR,
        message: "Step unified failed: raw stack detail",
        meta: { stepStatus: { unified: "failed" } },
      })
    ).toEqual({
      message: "Não foi possível concluir a sincronização.",
      error: "Não foi possível concluir a sincronização.",
      meta: { stepStatus: { unified: "failed" } },
    });
  });

  it("returns a reconnect-safe degraded error for authorised consent with zero resources", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.ERROR,
        message: "Step resources failed: raw provider payload",
        meta: {
          syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        },
      })
    ).toEqual({
      message:
        "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
      error:
        "Não encontramos contas ou cartões disponíveis nos consentimentos autorizados. Reconecte sua instituição e tente sincronizar novamente.",
      meta: {
        failureCode: "AUTHORIZED_CONSENT_ZERO_RESOURCES",
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
      },
    });
  });

  it("prioritizes reauthorization error when both degraded and reauthorization signals are present", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.ERROR,
        message: "Step resources failed: raw provider payload",
        meta: {
          resourcesReauthorizationRequiredCount: 1,
          syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
        },
      })
    ).toEqual({
      message:
        "Sua conexão expirou. Reconecte a instituição para continuar a sincronização.",
      error:
        "Sua conexão expirou. Reconecte a instituição para continuar a sincronização.",
      meta: {
        failureCode: "AUTHORIZED_CONSENT_ZERO_RESOURCES",
        resourcesReauthorizationRequiredCount: 1,
        syncFailureReason: "AUTHORISED_CONSENT_WITH_ZERO_RESOURCES",
      },
    });
  });

  it("falls back to generic safe error for unknown sync failure reasons", () => {
    const result = sanitizeSyncJobClientState({
      status: SyncJobStatus.ERROR,
      message: "Step resources failed: raw provider payload",
      meta: {
        syncFailureReason: "UNKNOWN_FUTURE_REASON",
      },
    });

    expect(result).toEqual({
      message: "Não foi possível concluir a sincronização.",
      error: "Não foi possível concluir a sincronização.",
      meta: {
        syncFailureReason: "UNKNOWN_FUTURE_REASON",
      },
    });
    expect(result.meta).not.toEqual(
      expect.objectContaining({ failureCode: expect.any(String) })
    );
  });

  it("does not derive failureCode for generic sync errors without reason mapping", () => {
    const result = sanitizeSyncJobClientState({
      status: SyncJobStatus.ERROR,
      message: "Step unified failed: raw stack detail",
      meta: { stepStatus: { unified: "failed" } },
    });

    expect(result).toEqual({
      message: "Não foi possível concluir a sincronização.",
      error: "Não foi possível concluir a sincronização.",
      meta: { stepStatus: { unified: "failed" } },
    });
    expect(result.meta).not.toEqual(
      expect.objectContaining({ failureCode: expect.any(String) })
    );
  });

  it("returns a safe canceled message", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.CANCELED,
        message: "Canceled by upstream timeout",
        meta: null,
      })
    ).toEqual({
      message: "A sincronização foi cancelada.",
      error: "A sincronização foi cancelada.",
      meta: null,
    });
  });

  it("preserves non-terminal projected messages and hides error details", () => {
    expect(
      sanitizeSyncJobClientState({
        status: SyncJobStatus.RUNNING,
        message: "Analisando transações...",
        meta: { categorizationTotal: 20 },
      })
    ).toEqual({
      message: "Analisando transações...",
      error: null,
      meta: { categorizationTotal: 20 },
    });
  });
});
