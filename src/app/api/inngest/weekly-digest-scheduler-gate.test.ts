import { evaluateWeeklyDigestSchedulerGate } from "./weekly-digest-scheduler-gate";

describe("evaluateWeeklyDigestSchedulerGate", () => {
  it("enables weekly scheduler by default when env is undefined", () => {
    expect(
      evaluateWeeklyDigestSchedulerGate({
        disableWeeklyDigest: undefined,
      })
    ).toEqual({
      enabled: true,
      reason: "enabled by default",
    });
  });

  it("disables weekly scheduler only when INNGEST_DISABLE_WEEKLY_DIGEST is true", () => {
    expect(
      evaluateWeeklyDigestSchedulerGate({
        disableWeeklyDigest: "true",
      })
    ).toEqual({
      enabled: false,
      reason: "disabled via INNGEST_DISABLE_WEEKLY_DIGEST=true",
    });
  });

  it("keeps weekly scheduler enabled for any non-true value", () => {
    expect(
      evaluateWeeklyDigestSchedulerGate({
        disableWeeklyDigest: "false",
      })
    ).toEqual({
      enabled: true,
      reason: "enabled by default",
    });

    expect(
      evaluateWeeklyDigestSchedulerGate({
        disableWeeklyDigest: "TRUE",
      })
    ).toEqual({
      enabled: true,
      reason: "enabled by default",
    });
  });
});
