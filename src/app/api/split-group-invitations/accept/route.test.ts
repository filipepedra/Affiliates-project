/** @jest-environment node */

import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";

jest.setTimeout(30000);

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

type SeedContext = {
  inviterId: string;
  inviterClerkId: string;
  inviteeId: string;
  inviteeClerkId: string;
  groupId: string;
};

const seedContext: SeedContext = {
  inviterId: "",
  inviterClerkId: "",
  inviteeId: "",
  inviteeClerkId: "",
  groupId: "",
};

describeIfDb("POST /api/split-group-invitations/accept", () => {
  beforeAll(async () => {
    seedContext.inviterClerkId = `clerk_inviter_${Date.now()}`;
    seedContext.inviteeClerkId = `clerk_invitee_${Date.now()}`;

    const [inviter, invitee] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.inviterClerkId,
          email: `inviter-${Date.now()}@example.com`,
          cpf: `444444444${Math.floor(Math.random() * 1000)}`,
          name: "Inviter",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seedContext.inviteeClerkId,
          email: `invitee-${Date.now()}@example.com`,
          cpf: `555555555${Math.floor(Math.random() * 1000)}`,
          name: "Invitee",
        },
      }),
    ]);

    seedContext.inviterId = inviter.id;
    seedContext.inviteeId = invitee.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Aceite",
        icon: "GA",
        createdByUserId: inviter.id,
        members: {
          create: {
            userId: inviter.id,
            role: "OWNER",
            status: "ACTIVE",
            defaultWeight: 1,
          },
        },
      },
    });

    seedContext.groupId = group.id;
  });

  afterAll(async () => {
    await prisma.splitGroupInvitation.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitGroupMember.deleteMany({
      where: { groupId: seedContext.groupId },
    });
    await prisma.splitGroup.deleteMany({
      where: { id: seedContext.groupId },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [seedContext.inviterId, seedContext.inviteeId] } },
    });
  });

  it("accepts a valid invitation", async () => {
    const token = `token_${Date.now()}`;
    await prisma.splitGroupInvitation.create({
      data: {
        groupId: seedContext.groupId,
        email: (await prisma.user.findUnique({
          where: { id: seedContext.inviteeId },
        }))!.email,
        token,
        invitedByUserId: seedContext.inviterId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    (auth as jest.Mock).mockResolvedValue({
      userId: seedContext.inviteeClerkId,
    });

    const request = new Request(
      "http://localhost/api/split-group-invitations/accept",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }
    );

    const response = await POST(request);
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.updatedInvite.status).toBe("ACCEPTED");
    expect(payload.data.member.status).toBe("ACTIVE");
  });

  it("expires invitations past their expiration", async () => {
    const token = `token_expired_${Date.now()}`;
    await prisma.splitGroupInvitation.create({
      data: {
        groupId: seedContext.groupId,
        email: (await prisma.user.findUnique({
          where: { id: seedContext.inviteeId },
        }))!.email,
        token,
        invitedByUserId: seedContext.inviterId,
        expiresAt: new Date(Date.now() - 60 * 1000),
      },
    });

    (auth as jest.Mock).mockResolvedValue({
      userId: seedContext.inviteeClerkId,
    });

    const request = new Request(
      "http://localhost/api/split-group-invitations/accept",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      }
    );

    const response = await POST(request);
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(410);
    expect(payload.success).toBe(false);

    const invitation = await prisma.splitGroupInvitation.findFirst({
      where: { token },
    });

    expect(invitation?.status).toBe("EXPIRED");
  });

  it("resets role to MEMBER when accepting an invite after leaving as owner", async () => {
    const token = `token_rejoin_${Date.now()}`;
    const invitee = await prisma.user.findUnique({
      where: { id: seedContext.inviteeId },
      select: { email: true },
    });
    if (!invitee?.email) {
      throw new Error("Expected invitee email");
    }

    const group = await prisma.splitGroup.create({
      data: {
        name: `Grupo Rejoin ${Date.now()}`,
        icon: "GR",
        createdByUserId: seedContext.inviterId,
        members: {
          create: [
            {
              userId: seedContext.inviterId,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: seedContext.inviteeId,
              role: "OWNER",
              status: "LEFT",
              defaultWeight: 1,
              leftAt: new Date(),
            },
          ],
        },
      },
    });

    try {
      await prisma.splitGroupInvitation.create({
        data: {
          groupId: group.id,
          email: invitee.email,
          token,
          invitedByUserId: seedContext.inviterId,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      (auth as jest.Mock).mockResolvedValue({
        userId: seedContext.inviteeClerkId,
      });

      const request = new Request(
        "http://localhost/api/split-group-invitations/accept",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        }
      );

      const response = await POST(request);
      if (!response) {
        throw new Error("Expected response to be defined");
      }
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(payload.data.member.status).toBe("ACTIVE");
      expect(payload.data.member.role).toBe("MEMBER");
    } finally {
      await prisma.splitGroupInvitation.deleteMany({
        where: { groupId: group.id },
      });
      await prisma.splitGroupMember.deleteMany({
        where: { groupId: group.id },
      });
      await prisma.splitGroup.delete({ where: { id: group.id } });
    }
  });
});
