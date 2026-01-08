import { validateOpenFinanceEnv } from "./env-validation";

describe("validateOpenFinanceEnv", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("should return null when all required environment variables are present", () => {
    process.env.CELCOIN_RP_CLIENT_ID = "test-client-id";
    process.env.CELCOIN_RP_CLIENT_SECRET = "test-client-secret";
    process.env.ONBOARD_API_URL = "https://api.test.com";
    process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT =
      "https://consent.test.com";
    process.env.NEXT_PUBLIC_CELCOIN_API_URL = "https://api.test.com";

    const result = validateOpenFinanceEnv({
      requireCelcoinCredentials: true,
      requireOnboardApiUrl: true,
      requirePublicCelcoinApiUrls: true,
    });

    expect(result).toBeNull();
  });

  it("should return error response when CELCOIN_RP_CLIENT_ID is missing and requireCelcoinCredentials is true", async () => {
    delete process.env.CELCOIN_RP_CLIENT_ID;
    process.env.CELCOIN_RP_CLIENT_SECRET = "test-client-secret";

    const result = validateOpenFinanceEnv({
      requireCelcoinCredentials: true,
      routeName: "[/api/test]",
    });

    expect(result).not.toBeNull();
    expect(result?.status).toBe(500);
    const body = await result!.json();
    expect(body).toEqual({
      error: "Server configuration error",
      message: "Celcoin credentials are not properly configured",
    });
  });

  it("should return error response when CELCOIN_RP_CLIENT_SECRET is missing and requireCelcoinCredentials is true", async () => {
    process.env.CELCOIN_RP_CLIENT_ID = "test-client-id";
    delete process.env.CELCOIN_RP_CLIENT_SECRET;

    const result = validateOpenFinanceEnv({
      requireCelcoinCredentials: true,
      routeName: "[/api/test]",
    });

    expect(result).not.toBeNull();
    expect(result?.status).toBe(500);
    const body = await result!.json();
    expect(body).toEqual({
      error: "Server configuration error",
      message: "Celcoin credentials are not properly configured",
    });
  });

  it("should return error response when ONBOARD_API_URL is missing and requireOnboardApiUrl is true", async () => {
    delete process.env.ONBOARD_API_URL;

    const result = validateOpenFinanceEnv({
      requireOnboardApiUrl: true,
      routeName: "[/api/test]",
    });

    expect(result).not.toBeNull();
    expect(result?.status).toBe(500);
    const body = await result!.json();
    expect(body).toEqual({
      error: "Server configuration error",
      message: "Onboard API URL is not configured",
    });
  });

  it("should return error response when NEXT_PUBLIC_CELCOIN_API_URL_CONSENT is missing and requirePublicCelcoinApiUrls is true", async () => {
    process.env.NEXT_PUBLIC_CELCOIN_API_URL = "https://api.test.com";
    delete process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT;

    const result = validateOpenFinanceEnv({
      requirePublicCelcoinApiUrls: true,
      routeName: "[/api/test]",
    });

    expect(result).not.toBeNull();
    expect(result?.status).toBe(500);
    const body = await result!.json();
    expect(body).toEqual({
      error: "Server configuration error",
      message: "API endpoints are not properly configured",
    });
  });

  it("should return error response when NEXT_PUBLIC_CELCOIN_API_URL is missing and requirePublicCelcoinApiUrls is true", async () => {
    process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT =
      "https://consent.test.com";
    delete process.env.NEXT_PUBLIC_CELCOIN_API_URL;

    const result = validateOpenFinanceEnv({
      requirePublicCelcoinApiUrls: true,
      routeName: "[/api/test]",
    });

    expect(result).not.toBeNull();
    expect(result?.status).toBe(500);
    const body = await result!.json();
    expect(body).toEqual({
      error: "Server configuration error",
      message: "API endpoints are not properly configured",
    });
  });

  it("should return null when Celcoin credentials are not required and missing", () => {
    delete process.env.CELCOIN_RP_CLIENT_ID;
    delete process.env.CELCOIN_RP_CLIENT_SECRET;

    const result = validateOpenFinanceEnv({
      requireCelcoinCredentials: false,
    });

    expect(result).toBeNull();
  });

  it("should return null when ONBOARD_API_URL is not required and missing", () => {
    delete process.env.ONBOARD_API_URL;

    const result = validateOpenFinanceEnv({
      requireOnboardApiUrl: false,
    });

    expect(result).toBeNull();
  });

  it("should return null when public Celcoin API URLs are not required and missing", () => {
    delete process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT;
    delete process.env.NEXT_PUBLIC_CELCOIN_API_URL;

    const result = validateOpenFinanceEnv({
      requirePublicCelcoinApiUrls: false,
    });

    expect(result).toBeNull();
  });
});
