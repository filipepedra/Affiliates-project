import { POST } from "./route";
import { NextRequest } from "next/server";

// Mock the Open Finance API
jest.mock("@/open-finance/api");
import { createConsentDirectly } from "@/open-finance/api";

describe("POST /api/consents/create", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Mock the environment variables
    process.env.CELCOIN_RP_CLIENT_ID = "test-client-id";
    process.env.CELCOIN_RP_CLIENT_SECRET = "test-client-secret";
    process.env.ONBOARD_API_URL = "https://test-onboard-url.com";
    process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT =
      "https://test-consent-url.com";
    process.env.NEXT_PUBLIC_CELCOIN_API_URL = "https://test-api-url.com";
  });

  it("returns an authorization URL and ID on success", async () => {
    const mockResponse = {
      authorizationUrl: "https://example.com/authorize",
      id: "consent-123",
    };
    (createConsentDirectly as jest.Mock).mockResolvedValue(mockResponse);

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678900",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(mockResponse);
    expect(createConsentDirectly).toHaveBeenCalledWith(
      "12345678900",
      "brand-123",
      ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
      undefined
    );
  });

  it("passes null expirationDateTime when explicitly provided", async () => {
    const mockResponse = {
      authorizationUrl: "https://example.com/authorize",
      id: "consent-123",
    };
    (createConsentDirectly as jest.Mock).mockResolvedValue(mockResponse);

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678900",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
        expirationDateTime: null,
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(mockResponse);
    expect(createConsentDirectly).toHaveBeenCalledWith(
      "12345678900",
      "brand-123",
      ["ACCOUNTS_READ", "TRANSACTIONS_READ"],
      null
    );
  });

  it("returns a 400 error if required fields are missing", async () => {
    const requestMissingCpf = new NextRequest(
      "http://localhost/api/consents/create",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: "brand-123",
          permissions: ["ACCOUNTS_READ"],
        }),
      }
    );

    let response = await POST(requestMissingCpf);
    let data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "Missing required fields: cpf, brandId, permissions"
    );

    const requestMissingBrandId = new NextRequest(
      "http://localhost/api/consents/create",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cpf: "12345678900",
          permissions: ["ACCOUNTS_READ"],
        }),
      }
    );

    response = await POST(requestMissingBrandId);
    data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "Missing required fields: cpf, brandId, permissions"
    );

    const requestMissingPermissions = new NextRequest(
      "http://localhost/api/consents/create",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cpf: "12345678900",
          brandId: "brand-123",
          permissions: [],
        }),
      }
    );

    response = await POST(requestMissingPermissions);
    data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "Missing required fields: cpf, brandId, permissions"
    );
  });

  it("returns a 500 error if Celcoin credentials are not configured", async () => {
    // Clear the environment variables
    delete process.env.CELCOIN_RP_CLIENT_ID;
    delete process.env.CELCOIN_RP_CLIENT_SECRET;

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678900",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe("Server configuration error");
    expect(data.message).toBe(
      "Celcoin credentials are not properly configured"
    );
  });

  it("returns a 500 error when createConsentDirectly throws", async () => {
    (createConsentDirectly as jest.Mock).mockRejectedValueOnce(
      new Error("upstream error")
    );

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678900",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe("Failed to create consent");
    expect(data.message).toBe(
      "An unexpected error occurred while creating the consent."
    );
  });
});
