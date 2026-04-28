/** @jest-environment node */

import {
  getMergedMetaCloudConfigDiagnostics,
  getWebhookSecretDiagnostics,
  isValidWabaId,
} from "./meta-webhook-config-diagnostics";

function buildValidEnv(
  overrides: Partial<NodeJS.ProcessEnv> = {}
): NodeJS.ProcessEnv {
  return {
    WHATSAPP_META_API_VERSION: "v23.0",
    WHATSAPP_META_PHONE_NUMBER_ID: "123456789",
    WHATSAPP_META_ACCESS_TOKEN: "meta-access-token",
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME: "weekly_digest_v3",
    WHATSAPP_META_WEBHOOK_VERIFY_TOKEN: "verify-token-min8",
    WHATSAPP_META_APP_SECRET: "app-secret-min8",
    WHATSAPP_META_WABA_ID: "987654321",
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe("isValidWabaId", () => {
  it("returns true for a numeric string", () => {
    expect(isValidWabaId("123456789")).toBe(true);
  });

  it("returns false for undefined", () => {
    expect(isValidWabaId(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isValidWabaId("")).toBe(false);
  });

  it("returns false for non-numeric string", () => {
    expect(isValidWabaId("abc")).toBe(false);
    expect(isValidWabaId("123abc")).toBe(false);
    expect(isValidWabaId("12.34")).toBe(false);
  });
});

describe("getWebhookSecretDiagnostics", () => {
  it("returns empty diagnostics when both secrets are present and valid", () => {
    const result = getWebhookSecretDiagnostics({
      WHATSAPP_META_WEBHOOK_VERIFY_TOKEN: "valid-token-1",
      WHATSAPP_META_APP_SECRET: "valid-secret-1",
    } as unknown as NodeJS.ProcessEnv);
    expect(result.missingKeys).toHaveLength(0);
    expect(result.invalidKeys).toHaveLength(0);
  });

  it("reports missing keys when secrets are absent", () => {
    const result = getWebhookSecretDiagnostics({} as unknown as NodeJS.ProcessEnv);
    expect(result.missingKeys).toContain("WHATSAPP_META_WEBHOOK_VERIFY_TOKEN");
    expect(result.missingKeys).toContain("WHATSAPP_META_APP_SECRET");
  });

  it("reports invalid when secret is shorter than 8 characters", () => {
    const result = getWebhookSecretDiagnostics({
      WHATSAPP_META_WEBHOOK_VERIFY_TOKEN: "short",
      WHATSAPP_META_APP_SECRET: "tooshrt",
    } as unknown as NodeJS.ProcessEnv);
    expect(result.invalidKeys).toContain("WHATSAPP_META_WEBHOOK_VERIFY_TOKEN");
    expect(result.invalidKeys).toContain("WHATSAPP_META_APP_SECRET");
  });
});

describe("getMergedMetaCloudConfigDiagnostics", () => {
  it("returns no missing or invalid keys for a fully valid env", () => {
    const result = getMergedMetaCloudConfigDiagnostics(buildValidEnv());
    expect(result.missingKeys).toHaveLength(0);
    expect(result.invalidKeys).toHaveLength(0);
  });

  it("reports WHATSAPP_META_WABA_ID as missing when absent", () => {
    const env = buildValidEnv();
    delete env.WHATSAPP_META_WABA_ID;
    const result = getMergedMetaCloudConfigDiagnostics(env);
    expect(result.missingKeys).toContain("WHATSAPP_META_WABA_ID");
    expect(result.invalidKeys).not.toContain("WHATSAPP_META_WABA_ID");
  });

  it("reports WHATSAPP_META_WABA_ID as invalid when non-numeric", () => {
    const env = buildValidEnv();
    env.WHATSAPP_META_WABA_ID = "not-a-number";
    const result = getMergedMetaCloudConfigDiagnostics(env);
    expect(result.missingKeys).not.toContain("WHATSAPP_META_WABA_ID");
    expect(result.invalidKeys).toContain("WHATSAPP_META_WABA_ID");
  });

  it("does not report WHATSAPP_META_WABA_ID when valid", () => {
    const result = getMergedMetaCloudConfigDiagnostics(buildValidEnv());
    expect(result.missingKeys).not.toContain("WHATSAPP_META_WABA_ID");
    expect(result.invalidKeys).not.toContain("WHATSAPP_META_WABA_ID");
  });

  it("deduplicates keys that appear in multiple diagnostic sources", () => {
    const env = buildValidEnv();
    delete env.WHATSAPP_META_ACCESS_TOKEN;
    const result = getMergedMetaCloudConfigDiagnostics(env);
    const accessTokenCount = result.missingKeys.filter(
      k => k === "WHATSAPP_META_ACCESS_TOKEN"
    ).length;
    expect(accessTokenCount).toBe(1);
  });
});
