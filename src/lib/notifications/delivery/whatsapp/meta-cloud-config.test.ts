/** @jest-environment node */

import { NotificationDeliverySendError } from "../../ports";
import {
  getMetaCloudConfigSafeDiagnostics,
  readMetaCloudConfig,
} from "./meta-cloud-config";

function buildEnv(
  overrides: Partial<Record<string, string>> = {}
): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    WHATSAPP_META_API_BASE_URL: "https://graph.facebook.com/",
    WHATSAPP_META_API_VERSION: "v23.0",
    WHATSAPP_META_PHONE_NUMBER_ID: "123456789",
    WHATSAPP_META_ACCESS_TOKEN: "secret-token",
    WHATSAPP_WEEKLY_DIGEST_TEMPLATE_NAME: "weekly_digest_v1",
    WHATSAPP_META_REQUEST_TIMEOUT_MS: "5000",
    ...overrides,
  } as unknown as NodeJS.ProcessEnv;
}

function expectConfigError(run: () => void): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(NotificationDeliverySendError);
    expect(
      (error as NotificationDeliverySendError).normalizedError
    ).toMatchObject({
      provider: "meta_cloud_api",
      failureClass: "terminal",
      reasonCode: "configuration_missing",
    });
    return;
  }

  throw new Error("Expected readMetaCloudConfig to throw");
}

describe("readMetaCloudConfig", () => {
  it("reads valid config and normalizes base url", () => {
    const config = readMetaCloudConfig(buildEnv());

    expect(config).toEqual({
      apiBaseUrl: "https://graph.facebook.com",
      apiVersion: "v23.0",
      phoneNumberId: "123456789",
      accessToken: "secret-token",
      weeklyDigestTemplateName: "weekly_digest_v1",
      requestTimeoutMs: 5000,
    });
  });

  it("uses default base url and timeout when omitted", () => {
    const config = readMetaCloudConfig(
      buildEnv({
        WHATSAPP_META_API_BASE_URL: "",
        WHATSAPP_META_REQUEST_TIMEOUT_MS: "",
      })
    );

    expect(config.apiBaseUrl).toBe("https://graph.facebook.com");
    expect(config.requestTimeoutMs).toBe(10000);
  });

  it("throws when required credentials are missing", () => {
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_ACCESS_TOKEN: "",
        })
      )
    );
  });

  it("throws for invalid base url protocol or host", () => {
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_API_BASE_URL: "http://graph.facebook.com",
        })
      )
    );
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_API_BASE_URL: "https://example.com",
        })
      )
    );
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_API_BASE_URL: "https://graph.facebook.com/custom-path",
        })
      )
    );
  });

  it("throws for invalid api version format", () => {
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_API_VERSION: "v23",
        })
      )
    );
  });

  it("throws for invalid phone number id format", () => {
    expectConfigError(() =>
      readMetaCloudConfig(
        buildEnv({
          WHATSAPP_META_PHONE_NUMBER_ID: "123abc",
        })
      )
    );
  });

  it("returns safe diagnostics for missing and invalid keys", () => {
    const diagnostics = getMetaCloudConfigSafeDiagnostics(
      buildEnv({
        WHATSAPP_META_API_BASE_URL: "https://graph.facebook.com/custom-path",
        WHATSAPP_META_API_VERSION: "bad-version",
        WHATSAPP_META_PHONE_NUMBER_ID: "",
        WHATSAPP_META_ACCESS_TOKEN: "",
      })
    );

    expect(diagnostics).toEqual({
      missingKeys: [
        "WHATSAPP_META_PHONE_NUMBER_ID",
        "WHATSAPP_META_ACCESS_TOKEN",
      ],
      invalidKeys: ["WHATSAPP_META_API_BASE_URL", "WHATSAPP_META_API_VERSION"],
      usedDefaultBaseUrl: false,
      baseUrlFormat: "invalid",
    });
  });

  it("marks base url format valid when default base url is used", () => {
    const diagnostics = getMetaCloudConfigSafeDiagnostics(
      buildEnv({
        WHATSAPP_META_API_BASE_URL: "",
      })
    );

    expect(diagnostics.baseUrlFormat).toBe("valid");
    expect(diagnostics.usedDefaultBaseUrl).toBe(true);
  });
});
