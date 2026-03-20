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
  outsiderClerkId: string;
  outsiderUserId: string;
  groupId: string;
  otherGroupId: string;
  ownerMemberId: string;
  recipientMemberId: string;
  inactiveMemberId: string;
  crossGroupMemberId: string;
};

const seedContext: SeedContext = {
  ownerClerkId: "",
  ownerUserId: "",
  outsiderClerkId: "",
  outsiderUserId: "",
  groupId: "",
  otherGroupId: "",
  ownerMemberId: "",
  recipientMemberId: "",
  inactiveMemberId: "",
  crossGroupMemberId: "",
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
    seedContext.outsiderUserId = outsider.id;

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
    const ownerMember = group.members.find(member => member.userId === owner.id);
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
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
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
        OR: [
          { clerkId: seedContext.ownerClerkId },
          { clerkId: seedContext.outsiderClerkId },
          { email: { contains: "pix-recipient-" } },
          { email: { contains: "pix-nameless-" } },
          { email: { contains: "pix-other-group-" } },
        ],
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
        keyType: "cpf",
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
    expect(payload.keyType).toBe("cpf");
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

  it("returns 422 when recipient has no usable merchant name", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const nameless = await prisma.user.create({
      data: {
        clerkId: `clerk_extra_nameless_${Date.now()}`,
        email: `extra-nameless-${Date.now()}@example.com`,
        cpf: `852963741${Math.floor(Math.random() * 10)}${Math.floor(
          Math.random() * 10
        )}`,
        name: null,
      },
    });

    const namelessMember = await prisma.splitGroupMember.create({
      data: {
        groupId: seedContext.groupId,
        userId: nameless.id,
        role: "MEMBER",
        status: "ACTIVE",
        defaultWeight: 1,
      },
    });

    try {
      const request = new Request(
        "http://localhost/api/split-groups/pix-code",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipientMemberId: namelessMember.id,
            keyType: "cpf",
            amountCents: 100,
          }),
        }
      );

      const response = await POST(request, {
        params: { groupId: seedContext.groupId },
      });
      const payload = await response.json();

      expect(response.status).toBe(422);
      expect(payload.error.code).toBe("PIX_KEY_UNAVAILABLE_OR_INVALID");
    } finally {
      await prisma.splitGroupMember.delete({ where: { id: namelessMember.id } });
      await prisma.user.delete({ where: { id: nameless.id } });
    }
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
