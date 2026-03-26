import {
  RuntimePolicyError,
  resolveRuntimePolicy,
  resolveWebAppUrl,
} from "../../config/runtime-policy";

describe("runtime policy", () => {
  test("loads development URL when development profile is selected", () => {
    const policy = resolveRuntimePolicy({
      env: {
        EXPO_PUBLIC_EAS_BUILD_PROFILE: "development",
        EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT: "http://localhost:3000",
      },
      isDev: true,
    });

    expect(policy.profile).toBe("development");
    expect(policy.webAppUrl).toBe("http://localhost:3000/");
    expect(policy.isLocalhostAllowed).toBe(true);
  });

  test("loads preview URL when preview profile is selected", () => {
    const policy = resolveRuntimePolicy({
      env: {
        EXPO_PUBLIC_EAS_BUILD_PROFILE: "preview",
        EXPO_PUBLIC_WEBAPP_URL_PREVIEW: "https://staging.useteller.com.br",
      },
      isDev: false,
    });

    expect(policy.profile).toBe("preview");
    expect(policy.webAppUrl).toBe("https://staging.useteller.com.br/");
    expect(policy.sanitizedHost).toBe("staging.useteller.com.br");
  });

  test("blocks localhost URL on release builds", () => {
    expect(() =>
      resolveWebAppUrl(
        "production",
        {
          EXPO_PUBLIC_WEBAPP_URL_PRODUCTION: "http://localhost:3000",
        },
        false
      )
    ).toThrow(RuntimePolicyError);

    try {
      resolveWebAppUrl(
        "production",
        {
          EXPO_PUBLIC_WEBAPP_URL_PRODUCTION: "http://localhost:3000",
        },
        false
      );
    } catch (error) {
      expect(error).toBeInstanceOf(RuntimePolicyError);
      expect((error as RuntimePolicyError).code).toBe("LOCALHOST_BLOCKED");
    }
  });

  test("throws when release build URL is missing", () => {
    expect(() =>
      resolveWebAppUrl(
        "production",
        {
          EXPO_PUBLIC_EAS_BUILD_PROFILE: "production",
        },
        false
      )
    ).toThrow(RuntimePolicyError);
  });
});
