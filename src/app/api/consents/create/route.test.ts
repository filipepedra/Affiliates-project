import { POST } from "./route";
import { NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

// Mock the Open Finance API
jest.mock("@/open-finance/api");
import { createConsentDirectly } from "@/open-finance/api";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));

describe("POST /api/consents/create", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (auth as jest.Mock).mockResolvedValue({ userId: "clerk_user_1" });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      cpf: "12345678909",
    });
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
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(mockResponse);
    expect(createConsentDirectly).toHaveBeenCalledWith(
      "12345678909",
      "brand-123",
      ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      undefined
    );
  });

  it("returns 401 when user is not authenticated", async () => {
    (auth as jest.Mock).mockResolvedValueOnce({ userId: null });

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(401);
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 403 when cpf does not belong to authenticated user", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce({
      cpf: "52998224725",
    });

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 400 when cpf is invalid", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "11111111111",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.message).toBe("CPF inválido");
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 400 when permissions contain invalid values", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "INVALID_PERMISSION"],
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.message).toBe("permissions contém valores inválidos");
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 404 when authenticated user is not found", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce(null);

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(404);
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("passes expirationDateTime when explicitly provided", async () => {
    const mockResponse = {
      authorizationUrl: "https://example.com/authorize",
      id: "consent-123",
    };
    (createConsentDirectly as jest.Mock).mockResolvedValue(mockResponse);
    const futureDate = new Date();
    futureDate.setMonth(futureDate.getMonth() + 1);
    futureDate.setMilliseconds(0);
    const expirationDateTime = futureDate
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");

    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
        expirationDateTime,
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual(mockResponse);
    expect(createConsentDirectly).toHaveBeenCalledWith(
      "12345678909",
      "brand-123",
      ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
      expirationDateTime
    );
  });

  it("returns 400 when expirationDateTime is not RFC3339", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
        expirationDateTime: "31/12/2099",
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "expirationDateTime deve estar no formato ISO-8601"
    );
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 400 when expirationDateTime is null", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
        expirationDateTime: null,
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "expirationDateTime deve estar no formato ISO-8601"
    );
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 400 when expirationDateTime is not future", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
        expirationDateTime: "2000-01-01T00:00:00Z",
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe("expirationDateTime deve ser uma data futura");
    expect(createConsentDirectly).not.toHaveBeenCalled();
  });

  it("returns 400 when expirationDateTime exceeds 12 months", async () => {
    const request = new NextRequest("http://localhost/api/consents/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpf: "12345678909",
        brandId: "brand-123",
        permissions: ["ACCOUNTS_READ", "ACCOUNTS_BALANCES_READ"],
        expirationDateTime: "2099-01-01T00:00:00Z",
      }),
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid request");
    expect(data.message).toBe(
      "expirationDateTime não pode ultrapassar 12 meses"
    );
    expect(createConsentDirectly).not.toHaveBeenCalled();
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
          cpf: "12345678909",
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
          cpf: "12345678909",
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
        cpf: "12345678909",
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
        cpf: "12345678909",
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
