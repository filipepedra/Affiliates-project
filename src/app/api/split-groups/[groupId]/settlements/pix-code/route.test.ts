/** @jest-environment node */

import { auth } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { describeIfDb } from "@/test/db-test-helpers";
import { POST } from "./route";
import * as staticPix from "@/lib/pix/static-pix";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.setTimeout(30000);

type SeedContext = {
  ownerClerkId: string;
  ownerUserId: string;
  recipientUserId: string;
  namelessRecipientUserId: string;
  outsiderClerkId: string;
  outsiderUserId: string;
  otherGroupMemberUserId: string;
  groupId: string;
  otherGroupId: string;
  ownerMemberId: string;
  recipientMemberId: string;
  inactiveMemberId: string;
  crossGroupMemberId: string;
  debtTransactionId: string;
  debtSplitId: string;
};

const seedContext: SeedContext = {
  ownerClerkId: "",
  ownerUserId: "",
  recipientUserId: "",
  namelessRecipientUserId: "",
  outsiderClerkId: "",
  outsiderUserId: "",
  otherGroupMemberUserId: "",
  groupId: "",
  otherGroupId: "",
  ownerMemberId: "",
  recipientMemberId: "",
  inactiveMemberId: "",
  crossGroupMemberId: "",
  debtTransactionId: "",
  debtSplitId: "",
};

describeIfDb("POST /api/split-groups/[groupId]/settlements/pix-code", () => {
  beforeAll(async () => {
    const stamp = Date.now();
    const cpfBase = String(stamp).slice(-9);
    seedContext.ownerClerkId = `clerk_owner_${stamp}`;
    seedContext.outsiderClerkId = `clerk_outsider_${stamp}`;

    const [owner, recipient, namelessRecipient, outsider, otherGroupMember] =
      await prisma.$transaction([
        prisma.user.create({
          data: {
            clerkId: seedContext.ownerClerkId,
            email: `pix-owner-${stamp}@example.com`,
            cpf: `${cpfBase}01`,
            name: "Owner User",
          },
        }),
        prisma.user.create({
          data: {
            clerkId: `clerk_recipient_${stamp}`,
            email: `pix-recipient-${stamp}@example.com`,
            cpf: `${cpfBase}02`,
            name: "Recipient User",
          },
        }),
        prisma.user.create({
          data: {
            clerkId: `clerk_nameless_${stamp}`,
            email: `pix-nameless-${stamp}@example.com`,
            cpf: `${cpfBase}03`,
            name: null,
          },
        }),
        prisma.user.create({
          data: {
            clerkId: seedContext.outsiderClerkId,
            email: `pix-outsider-${stamp}@example.com`,
            cpf: `${cpfBase}04`,
            name: "Outsider User",
          },
        }),
        prisma.user.create({
          data: {
            clerkId: `clerk_other_group_${stamp}`,
            email: `pix-other-group-${stamp}@example.com`,
            cpf: `${cpfBase}05`,
            name: "Other Group User",
          },
        }),
      ]);

    seedContext.ownerUserId = owner.id;
    seedContext.recipientUserId = recipient.id;
    seedContext.namelessRecipientUserId = namelessRecipient.id;
    seedContext.outsiderUserId = outsider.id;
    seedContext.otherGroupMemberUserId = otherGroupMember.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Pix Teste",
        icon: "users",
        createdByUserId: owner.id,
        members: {
          create: [
            {
              userId: owner.id,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: recipient.id,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: namelessRecipient.id,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          ],
        },
      },
      include: {
        members: {
          select: {
            id: true,
            userId: true,
          },
        },
      },
    });

    seedContext.groupId = group.id;
    const ownerMember = group.members.find(
      member => member.userId === owner.id
    );
    const recipientMember = group.members.find(
      member => member.userId === recipient.id
    );
    const namelessMember = group.members.find(
      member => member.userId === namelessRecipient.id
    );
    if (!ownerMember || !recipientMember || !namelessMember) {
      throw new Error("Missing required seeded members");
    }

    seedContext.ownerMemberId = ownerMember.id;
    seedContext.recipientMemberId = recipientMember.id;
    seedContext.inactiveMemberId = namelessMember.id;

    await prisma.splitGroupMember.update({
      where: { id: seedContext.inactiveMemberId },
      data: {
        status: "LEFT",
        leftAt: new Date(),
      },
    });

    const otherGroup = await prisma.splitGroup.create({
      data: {
        name: "Grupo Externo",
        icon: "home",
        createdByUserId: otherGroupMember.id,
        members: {
          create: {
            userId: otherGroupMember.id,
            role: "OWNER",
            status: "ACTIVE",
            defaultWeight: 1,
          },
        },
      },
      include: {
        members: {
          select: {
            id: true,
            userId: true,
          },
        },
      },
    });

    const crossMember = otherGroup.members.find(
      member => member.userId === otherGroupMember.id
    );
    if (!crossMember) {
      throw new Error("Missing cross-group member");
    }
    seedContext.otherGroupId = otherGroup.id;
    seedContext.crossGroupMemberId = crossMember.id;

    const debtTransaction = await prisma.unifiedTransactions.create({
      data: {
        sourceType: "TEST",
        transactionId: `pix-settle-debt-${stamp}`,
        transactionName: "Acerto pendente",
        amount: 200,
        brazilianAmount: 200,
        currency: "BRL",
        transactionDate: new Date("2026-03-20T00:00:00.000Z"),
        transactionDateTime: new Date("2026-03-20T12:00:00.000Z"),
        creditDebitType: "DEBITO",
        userId: recipient.id,
        monthYear: "2026-03",
        dayOfWeek: 5,
        amountAbs: 200,
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
      },
    });
    seedContext.debtTransactionId = debtTransaction.id;

    const debtSplit = await prisma.transactionSplit.create({
      data: {
        unifiedTransactionId: debtTransaction.id,
        groupId: seedContext.groupId,
        createdByUserId: recipient.id,
        participants: {
          create: [
            {
              userId: recipient.id,
              shareBps: 2500,
              shareAmountCents: 5000,
            },
            {
              userId: owner.id,
              shareBps: 7500,
              shareAmountCents: 15000,
            },
          ],
        },
      },
    });
    seedContext.debtSplitId = debtSplit.id;
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.transactionSplitParticipant.deleteMany({
      where: { transactionSplitId: seedContext.debtSplitId },
    });
    await prisma.transactionSplit.deleteMany({
      where: { id: seedContext.debtSplitId },
    });
    await prisma.unifiedTransactions.deleteMany({
      where: { id: seedContext.debtTransactionId },
    });
    await prisma.splitGroupMember.deleteMany({
      where: {
        OR: [
          { groupId: seedContext.groupId },
          { id: seedContext.crossGroupMemberId },
        ],
      },
    });
    await prisma.splitGroup.deleteMany({
      where: {
        id: { in: [seedContext.groupId, seedContext.otherGroupId] },
      },
    });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            seedContext.ownerUserId,
            seedContext.recipientUserId,
            seedContext.namelessRecipientUserId,
            seedContext.outsiderUserId,
            seedContext.otherGroupMemberUserId,
          ],
        },
      },
    });
  });

  it("returns 200 and generated copy-paste code for valid request", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "email",
        amountCents: 12345,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.txid).toBeTruthy();
    expect(payload.recipientMemberId).toBe(seedContext.recipientMemberId);
    expect(payload.keyType).toBe("email");
    expect(payload.amountCents).toBe(12345);
    expect(payload.copyPasteCode).toEqual(expect.stringMatching(/^000201/));
  });

  it("returns 400 for invalid request payload", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 0,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
  });

  it("returns 400 when amountCents exceeds max settlement cap", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 10000001,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
    expect(payload.error.message).toBe(
      "Valor do acerto excede o limite permitido"
    );
  });

  it("returns 401 for unauthenticated or unmapped user", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "email",
        amountCents: 100,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 401 for authenticated session without matching app user", async () => {
    (auth as jest.Mock).mockResolvedValue({
      userId: `clerk_unknown_${Date.now()}`,
    });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "email",
        amountCents: 100,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 403 when requester is not active in the group", async () => {
    (auth as jest.Mock).mockResolvedValue({
      userId: seedContext.outsiderClerkId,
    });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "email",
        amountCents: 100,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error.code).toBe("FORBIDDEN_GROUP_ACCESS");
  });

  it("returns 404 when recipient member is not from the same group", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.crossGroupMemberId,
        keyType: "email",
        amountCents: 100,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error.code).toBe("GROUP_OR_MEMBER_NOT_FOUND");
  });

  it("returns 404 when recipient member is not active", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.inactiveMemberId,
        keyType: "cpf",
        amountCents: 100,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.error.code).toBe("GROUP_OR_MEMBER_NOT_FOUND");
  });

  it("returns 400 when amount is greater than current debt", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });
    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 15001,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe("INVALID_REQUEST");
  });

  it("returns 200 for email key type path", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "email",
        amountCents: 3000,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.keyType).toBe("email");
    expect(payload.copyPasteCode).toEqual(expect.stringMatching(/^000201/));
  });

  it("returns 422 when pix generation fails with invalid pix key", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });
    const spy = jest
      .spyOn(staticPix, "generateStaticPixCode")
      .mockImplementationOnce(() => {
        throw new staticPix.StaticPixGenerationError(
          "INVALID_PIX_KEY",
          "invalid pix key"
        );
      });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 1000,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(422);
    expect(payload.error.code).toBe("PIX_KEY_UNAVAILABLE_OR_INVALID");
  });

  it("captures sentry for static pix generation internal failures", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });
    const spy = jest
      .spyOn(staticPix, "generateStaticPixCode")
      .mockImplementationOnce(() => {
        throw new staticPix.StaticPixGenerationError(
          "PIX_CODE_GENERATION_FAILED",
          "pix-utils failure"
        );
      });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 1000,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(payload.error.code).toBe("PIX_CODE_GENERATION_FAILED");
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it("returns 500 when pix generation throws an unexpected error", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });
    const spy = jest
      .spyOn(staticPix, "generateStaticPixCode")
      .mockImplementationOnce(() => {
        throw new Error("unexpected generation error");
      });

    const request = new Request("http://localhost/api/split-groups/pix-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientMemberId: seedContext.recipientMemberId,
        keyType: "cpf",
        amountCents: 12345,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    const payload = await response.json();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(payload.error.code).toBe("PIX_CODE_GENERATION_FAILED");
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
