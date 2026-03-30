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
      { transactionId: "tx-1", accountId: "acc-shared" },
      { transactionId: "tx-2", accountId: "acc-shared" },
    ]);
  });

  it("authorizes through UserAccountAccess and returns global transactions for linked users", async () => {
    auth
      .mockResolvedValueOnce({ userId: "clerk-a" })
      .mockResolvedValueOnce({ userId: "clerk-b" });
    resolveUserAccountAccessByClerkId
      .mockResolvedValueOnce({
        user: { id: "user-a" },
        accountAccess: { accountId: "acc-shared", consentId: "consent-a" },
      })
      .mockResolvedValueOnce({
        user: { id: "user-b" },
        accountAccess: { accountId: "acc-shared", consentId: "consent-b" },
      });

    const responseA = await GET(new Request("http://localhost"), {
      params: { accountId: "acc-shared" },
    });
    const payloadA = await responseA.json();

    const responseB = await GET(new Request("http://localhost"), {
      params: { accountId: "acc-shared" },
    });
    const payloadB = await responseB.json();

    expect(responseA.status).toBe(200);
    expect(responseB.status).toBe(200);
    expect(payloadA.transactions).toEqual(payloadB.transactions);
    expect(prisma.transaction.findMany).toHaveBeenCalledWith({
      where: { accountId: "acc-shared" },
      orderBy: { transactionDateTime: "desc" },
    });
  });
});
