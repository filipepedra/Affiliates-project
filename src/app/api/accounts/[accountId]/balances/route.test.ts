import { POST } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: {
      update: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/open-finance/api", () => ({
  accountsApi: {
    getBalance: jest.fn(),
  },
}));
const { accountsApi } = jest.requireMock("@/open-finance/api");

jest.mock("@/lib/serializers/account", () => ({
  serializeAccount: jest.fn((account: unknown) => account),
}));

jest.mock("@/open-finance/helper", () => ({
  logOpenFinanceError: jest.fn(),
}));
const { logOpenFinanceError } = jest.requireMock("@/open-finance/helper");

jest.mock("@/lib/user-account-access", () => ({
  resolveUserAccountAccessByClerkId: jest.fn(),
}));
const { resolveUserAccountAccessByClerkId } = jest.requireMock(
  "@/lib/user-account-access"
);

describe("POST /api/accounts/[accountId]/balances", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    auth.mockResolvedValue({ userId: "clerk-1" });
    resolveUserAccountAccessByClerkId.mockResolvedValue({
      user: { id: "user-1" },
      accountAccess: {
        accountId: "external-acc-1",
        accountDbId: "account-db-1",
        consentId: "consent-1",
        account: {
          id: "account-db-1",
          accountId: "external-acc-1",
        },
        consent: {
          organizationName: "Banco Teste",
          organizationLogo: "logo",
        },
      },
    });
    accountsApi.getBalance.mockResolvedValue({
      availableAmount: { amount: "100.5", currency: "BRL" },
      blockedAmount: { amount: "20", currency: "BRL" },
      automaticallyInvestedAmount: { amount: "0", currency: "BRL" },
      updateDateTime: "2026-03-31T10:00:00.000Z",
    });
    prisma.account.update.mockResolvedValue({
      id: "account-db-1",
      accountId: "external-acc-1",
      availableAmount: 100.5,
      blockedAmount: 20,
      automaticallyInvestedAmount: 0,
    });
  });

  it("returns 401 when user is unauthenticated", async () => {
    auth.mockResolvedValueOnce({ userId: null });

    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "account-db-1" },
    });

    expect(response.status).toBe(401);
    expect(resolveUserAccountAccessByClerkId).not.toHaveBeenCalled();
  });

  it("returns 404 when user/account access cannot be resolved", async () => {
    resolveUserAccountAccessByClerkId.mockResolvedValueOnce({
      user: null,
      accountAccess: null,
    });

    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "account-db-1" },
    });

    expect(response.status).toBe(404);
    expect(accountsApi.getBalance).not.toHaveBeenCalled();
  });

  it("updates and returns serialized account using resolved account access", async () => {
    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "account-db-1" },
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(resolveUserAccountAccessByClerkId).toHaveBeenCalledTimes(1);
    expect(resolveUserAccountAccessByClerkId).toHaveBeenCalledWith(
      "clerk-1",
      "account-db-1"
    );
    expect(accountsApi.getBalance).toHaveBeenCalledWith(
      "consent-1",
      "external-acc-1"
    );
    expect(prisma.account.update).toHaveBeenCalledWith({
      where: { id: "account-db-1" },
      data: {
        availableAmount: 100.5,
        availableAmountCurrency: "BRL",
        blockedAmount: 20,
        blockedAmountCurrency: "BRL",
        automaticallyInvestedAmount: 0,
        automaticallyInvestedAmountCurrency: "BRL",
        balanceUpdateDateTime: "2026-03-31T10:00:00.000Z",
      },
    });
    expect(payload.message).toBe("Saldo atualizado com sucesso");
    expect(payload.account.consentId).toBe("consent-1");
  });

  it("returns 500 and logs when Open Finance balance fetch fails", async () => {
    accountsApi.getBalance.mockRejectedValueOnce(new Error("boom"));

    const response = await POST(new Request("http://localhost"), {
      params: { accountId: "account-db-1" },
    });

    expect(response.status).toBe(500);
    expect(logOpenFinanceError).toHaveBeenCalledTimes(1);
    expect(prisma.account.update).not.toHaveBeenCalled();
  });
});
