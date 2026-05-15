import { GET } from "./route";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));
const { auth } = jest.requireMock("@clerk/nextjs/server");

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: {
      findMany: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@/lib/user-account-access", () => ({
  resolveUserAccountAccessByClerkId: jest.fn(),
}));
const { resolveUserAccountAccessByClerkId } = jest.requireMock(
  "@/lib/user-account-access"
);

jest.mock("@/lib/serializers", () => ({
  serializeTransaction: jest.fn((transaction: unknown) => transaction),
}));

describe("GET /api/accounts/[accountId]/transactions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transaction.findMany.mockResolvedValue([
      { transactionId: "tx-1", accountDbId: "account-db-shared" },
      { transactionId: "tx-2", accountDbId: "account-db-shared" },
    ]);
  });

  it("authorizes through UserAccountAccess and returns global transactions for linked users", async () => {
    auth
      .mockResolvedValueOnce({ userId: "clerk-a" })
      .mockResolvedValueOnce({ userId: "clerk-b" });
    resolveUserAccountAccessByClerkId
      .mockResolvedValueOnce({
        user: { id: "user-a" },
        accountAccess: {
          accountId: "external-shared",
          accountDbId: "account-db-shared",
          consentId: "consent-a",
          account: { id: "account-db-shared", accountId: "external-shared" },
        },
      })
      .mockResolvedValueOnce({
        user: { id: "user-b" },
        accountAccess: {
          accountId: "external-shared",
          accountDbId: "account-db-shared",
          consentId: "consent-b",
          account: { id: "account-db-shared", accountId: "external-shared" },
        },
      });

    const responseA = await GET(new Request("http://localhost"), {
      params: { accountId: "account-db-shared" },
    });
    const payloadA = await responseA.json();

    const responseB = await GET(new Request("http://localhost"), {
      params: { accountId: "account-db-shared" },
    });
    const payloadB = await responseB.json();

    expect(responseA.status).toBe(200);
    expect(responseB.status).toBe(200);
    expect(payloadA.transactions).toEqual(payloadB.transactions);
    expect(resolveUserAccountAccessByClerkId).toHaveBeenCalledWith(
      "clerk-a",
      "account-db-shared"
    );
    expect(resolveUserAccountAccessByClerkId).toHaveBeenCalledWith(
      "clerk-b",
      "account-db-shared"
    );
    expect(prisma.transaction.findMany).toHaveBeenCalledWith({
      where: { accountDbId: "account-db-shared" },
      orderBy: { transactionDateTime: "desc" },
    });
  });

  it("returns 401 when there is no auth session", async () => {
    auth.mockResolvedValue({ userId: null });

    const response = await GET(new Request("http://localhost"), {
      params: { accountId: "acc-shared" },
    });

    expect(response.status).toBe(401);
  });

  it("returns 404 when the authenticated user is missing from the database", async () => {
    auth.mockResolvedValue({ userId: "clerk-a" });
    resolveUserAccountAccessByClerkId.mockResolvedValue({
      user: null,
      accountAccess: null,
    });

    const response = await GET(new Request("http://localhost"), {
      params: { accountId: "acc-shared" },
    });

    expect(response.status).toBe(404);
  });

  it("returns 404 when the user has no authorised access to the account", async () => {
    auth.mockResolvedValue({ userId: "clerk-a" });
    resolveUserAccountAccessByClerkId.mockResolvedValue({
      user: { id: "user-a" },
      accountAccess: null,
    });

    const response = await GET(new Request("http://localhost"), {
      params: { accountId: "acc-shared" },
    });

    expect(response.status).toBe(404);
  });
});
