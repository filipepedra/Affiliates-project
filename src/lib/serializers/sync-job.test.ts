import { SyncJobStatus } from "@prisma/client";
import {
  sanitizeSyncJobClientState,
  sanitizeSyncJobMeta,
} from "./sync-job";

describe("sync-job serializer", () => {
  it("keeps only allowlisted sync meta fields", () => {
    expect(
      sanitizeSyncJobMeta({
        resourcesRefreshFailedCount: 1,
        resourcesReauthorizationRequiredCount: 1,
        resourcesRefreshFailedConsentIdsSample: ["consent-a"],
      })
    ).toEqual({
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
