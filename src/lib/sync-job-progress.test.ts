import { SyncJobStatus } from "@prisma/client";
import { projectSyncJobForClient } from "./sync-job-progress";

function makeJob(
  overrides: Partial<Parameters<typeof projectSyncJobForClient>[0]["job"]> = {}
) {
  return {
    status: SyncJobStatus.RUNNING,
    step: "consents",
    progressPct: 42,
    message: null,
    meta: {},
    ...overrides,
  };
}

describe("projectSyncJobForClient", () => {
  it("projects resources step to 10%", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({ step: "resources", progressPct: 99 }),
      remainingCategorizationCount: 0,
    });

    expect(projected.status).toBe(SyncJobStatus.RUNNING);
    expect(projected.progressPct).toBe(10);
    expect(projected.categorizationPhase).toBeNull();
  });

  it("projects non-categorization steps to macro targets", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({ step: "account-transactions", progressPct: 99 }),
      remainingCategorizationCount: 0,
    });

    expect(projected.status).toBe(SyncJobStatus.RUNNING);
    expect(projected.progressPct).toBe(33);
    expect(projected.categorizationPhase).toBeNull();
  });

  it("returns 100 for SUCCESS on non-categorization steps", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({
        status: SyncJobStatus.SUCCESS,
        step: "unified",
        progressPct: 60,
      }),
      remainingCategorizationCount: 0,
    });

    expect(projected.progressPct).toBe(100);
    expect(projected.categorizationPhase).toBeNull();
  });

  it("keeps SUCCESS as terminal even if categorization remains pending", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({
        status: SyncJobStatus.SUCCESS,
        step: "categorization-enqueued",
        progressPct: 100,
        message: "Sync completed",
        meta: { categorizationTotal: 20 },
      }),
      remainingCategorizationCount: 4,
    });

    expect(projected.status).toBe(SyncJobStatus.SUCCESS);
    expect(projected.progressPct).toBe(100);
    expect(projected.message).toBe("Sync completed");
    expect(projected.categorizationPhase).toBeNull();
  });

  it("keeps first half of categorization under 'Categorizando transações'", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({
        status: SyncJobStatus.RUNNING,
        step: "categorization-enqueued",
        progressPct: 100,
        meta: { categorizationTotal: 20 },
      }),
      remainingCategorizationCount: 13,
    });

    expect(projected.status).toBe(SyncJobStatus.RUNNING);
    expect(projected.progressPct).toBe(74);
    expect(projected.message).toBe("Categorizando transações...");
    expect(projected.categorizationPhase).toBe("categorizing");
  });

  it("returns 100 when categorization is finished", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({
        status: SyncJobStatus.SUCCESS,
        step: "categorization-enqueued",
        progressPct: 100,
      }),
      remainingCategorizationCount: 0,
    });

    expect(projected.status).toBe(SyncJobStatus.SUCCESS);
    expect(projected.progressPct).toBe(100);
    expect(projected.categorizationPhase).toBeNull();
  });

  it("projects categorization progress while RUNNING and pending", () => {
    const projected = projectSyncJobForClient({
      job: makeJob({
        status: SyncJobStatus.RUNNING,
        step: "categorization-enqueued",
        progressPct: 99,
        meta: { categorizationTotal: 20 },
      }),
      remainingCategorizationCount: 5,
    });

    expect(projected.status).toBe(SyncJobStatus.RUNNING);
    expect(projected.progressPct).toBe(90);
    expect(projected.categorizationPhase).toBe("analyzing");
  });
});
