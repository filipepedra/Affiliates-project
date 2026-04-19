import {
  WeeklyDigestE2EError,
  executeWeeklyDigestE2E,
  parseExecuteWeeklyDigestCliArgs,
  validateMetaRuntimeConfig,
  type ExecuteWeeklyDigestCliArgs,
  type RuntimeEvidence,
  type WeeklyDigestE2EDeps,
} from "../notifications/weekly-digest-e2e-core";

function buildBaseArgs(
  overrides: Partial<ExecuteWeeklyDigestCliArgs> = {}
): ExecuteWeeklyDigestCliArgs {
  return {
    email: "paiva240@gmail.com",
    target: "local",
    prodProvider: "vercel",
    meta: {
      metaApiVersion: "v25.0",
      metaPhoneNumberId: "693257043875025",
      metaAccessToken: "EAAXXX_VALID_TOKEN_1234567890",
      templateName: "weekly_digest",
    },
    ...overrides,
  };
}

function buildDeps(
  overrides: Partial<WeeklyDigestE2EDeps> = {}
): WeeklyDigestE2EDeps {
  return {
    resolveWeekPeriod: jest.fn(() => ({
      weekRef: "2026-04-06",
      startAt: "2026-04-06T00:00:00.000-03:00",
      endAt: "2026-04-12T23:59:59.999-03:00",
    })),
    checkEligibilityByEmail: jest.fn(async () => ({
      userId: "user_1",
      eligible: true,
      reasonCodes: ["WHATSAPP_OPT_IN_PRESENT", "PHONE_RESOLVED_FROM_CLERK"],
      whatsappOptIn: true,
      phoneStatus: "resolved" as const,
    })),
    executeLocalMode: jest.fn(async ({ mode }): Promise<RuntimeEvidence> => {
      if (mode === "dry_run") {
        return {
          runtimeOutcome: "skipped" as const,
          reasonCodes: ["DRY_RUN"],
          notificationRunId: "run_dry",
          notificationDeliveryId: "del_dry",
          providerMessageId: null,
        };
      }

      return {
        runtimeOutcome: "queued" as const,
        reasonCodes: [],
        notificationRunId: "run_live",
        notificationDeliveryId: "del_live",
        providerMessageId: "wamid.123",
      };
    }),
    verifyLocalPersistence: jest.fn(async () => ({
      runExists: true,
      deliveryExists: true,
    })),
    upsertProductionEnv: jest.fn(async () => ({
      provider: "vercel" as const,
      updatedKeys: [
        "WHATSAPP_META_API_VERSION",
        "WHATSAPP_META_PHONE_NUMBER_ID",
        "WHATSAPP_META_ACCESS_TOKEN",
        "WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME",
      ],
    })),
    resolveProductionUserId: jest.fn(async ({ localUserId }) => localUserId),
    executeProductionMode: jest.fn(
      async ({ mode }): Promise<RuntimeEvidence> => {
        if (mode === "dry_run") {
          return {
            runtimeOutcome: "skipped" as const,
            reasonCodes: ["DRY_RUN"],
            notificationRunId: "prod_run_dry",
            notificationDeliveryId: "prod_del_dry",
            providerMessageId: null,
          };
        }

        return {
          runtimeOutcome: "queued" as const,
          reasonCodes: [],
          notificationRunId: "prod_run_live",
          notificationDeliveryId: "prod_del_live",
          providerMessageId: "wamid.prod.123",
        };
      }
    ),
    verifyProductionReadback: jest.fn(async () => ({
      found: true,
      deliveryStatus: "QUEUED" as const,
      providerMessageId: "wamid.prod.123",
    })),
    logInfo: jest.fn(),
    captureException: jest.fn(),
    ...overrides,
  };
}

describe("weekly-digest-e2e-core", () => {
  it("fails when one required meta var is missing", () => {
    const argv = [
      "--email",
      "paiva240@gmail.com",
      "--target",
      "local",
      "--meta-api-version",
      "v25.0",
      "--meta-phone-number-id",
      "693257043875025",
      "--template-name",
      "weekly_digest",
    ];

    expect(() =>
      parseExecuteWeeklyDigestCliArgs(argv, {
        NODE_ENV: "test",
      } as NodeJS.ProcessEnv)
    ).toThrowError(WeeklyDigestE2EError);
  });

  it("fails validation for invalid meta var formats", () => {
    const issues = validateMetaRuntimeConfig({
      metaApiVersion: "25.0",
      metaPhoneNumberId: "abc",
      metaAccessToken: "short token",
      templateName: "weekly-digest",
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        "meta-api-version must match vNN.N",
        "meta-phone-number-id must be numeric",
        "meta-access-token is invalid",
        "template-name must contain only letters, numbers, and underscore",
      ])
    );
  });

  it("passes local success path", async () => {
    const deps = buildDeps();
    const report = await executeWeeklyDigestE2E(buildBaseArgs(), deps);

    expect(report.local?.dryRun.runtimeOutcome).toBe("skipped");
    expect(report.local?.live.runtimeOutcome).toBe("queued");
    expect(report.local?.live.providerMessageId).toBe("wamid.123");
    expect(report.local?.verification.runExists).toBe(true);
    expect(report.local?.verification.deliveryExists).toBe(true);
  });

  it("fails when production env upsert fails", async () => {
    const deps = buildDeps({
      upsertProductionEnv: jest.fn(async () => {
        throw new Error("Vercel auth missing");
      }),
    });

    await expect(
      executeWeeklyDigestE2E(
        buildBaseArgs({
          target: "production",
          productionBaseUrl: "https://app.example.com",
          productionAdminBearerToken: "prod_token",
        }),
        deps
      )
    ).rejects.toMatchObject({
      code: "PRODUCTION_ENV_UPSERT_FAILED",
    });
  });

  it("fails when live is dedupe blocked", async () => {
    const deps = buildDeps({
      executeLocalMode: jest.fn(async ({ mode }): Promise<RuntimeEvidence> => {
        if (mode === "dry_run") {
          return {
            runtimeOutcome: "skipped" as const,
            reasonCodes: ["DRY_RUN"],
            notificationRunId: "run_dry",
            notificationDeliveryId: "del_dry",
            providerMessageId: null,
          };
        }

        return {
          runtimeOutcome: "skipped" as const,
          reasonCodes: ["DELIVERY_ALREADY_EXISTS_FOR_PERIOD"],
          notificationRunId: "run_live",
          notificationDeliveryId: "del_live",
          providerMessageId: null,
        };
      }),
    });

    await expect(
      executeWeeklyDigestE2E(buildBaseArgs(), deps)
    ).rejects.toMatchObject({ code: "DEDUPE_LIVE_BLOCKED" });
  });

  it("fails when live accepted delivery has no providerMessageId", async () => {
    const deps = buildDeps({
      executeLocalMode: jest.fn(async ({ mode }): Promise<RuntimeEvidence> => {
        if (mode === "dry_run") {
          return {
            runtimeOutcome: "skipped" as const,
            reasonCodes: ["DRY_RUN"],
            notificationRunId: "run_dry",
            notificationDeliveryId: "del_dry",
            providerMessageId: null,
          };
        }

        return {
          runtimeOutcome: "queued" as const,
          reasonCodes: [],
          notificationRunId: "run_live",
          notificationDeliveryId: "del_live",
          providerMessageId: null,
        };
      }),
    });

    await expect(
      executeWeeklyDigestE2E(buildBaseArgs(), deps)
    ).rejects.toMatchObject({ code: "LIVE_PROVIDER_MESSAGE_ID_MISSING" });
  });
});
