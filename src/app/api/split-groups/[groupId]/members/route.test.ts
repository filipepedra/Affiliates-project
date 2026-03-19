/** @jest-environment node */

import { DELETE, POST } from "./route";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

jest.setTimeout(30000);

type SeedContext = {
  ownerUserId: string;
  ownerClerkId: string;
  memberUserId: string;
  memberClerkId: string;
  groupId: string;
};

const seedContext: SeedContext = {
  ownerUserId: "",
  ownerClerkId: "",
  memberUserId: "",
  memberClerkId: "",
  groupId: "",
};

describeIfDb("split-group members routes", () => {
  beforeAll(async () => {
    seedContext.ownerClerkId = `clerk_owner_${Date.now()}`;
    seedContext.memberClerkId = `clerk_member_${Date.now()}`;

    const [owner, member] = await prisma.$transaction([
      prisma.user.create({
        data: {
          clerkId: seedContext.ownerClerkId,
          email: `owner-${Date.now()}@example.com`,
          cpf: `222222222${Math.floor(Math.random() * 1000)}`,
          name: "Owner User",
        },
      }),
      prisma.user.create({
        data: {
          clerkId: seedContext.memberClerkId,
          email: `member-${Date.now()}@example.com`,
          cpf: `333333333${Math.floor(Math.random() * 1000)}`,
          name: "Member User",
        },
      }),
    ]);

    seedContext.ownerUserId = owner.id;
    seedContext.memberUserId = member.id;

    const group = await prisma.splitGroup.create({
      data: {
        name: "Grupo Convite",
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
              userId: member.id,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          ],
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
      where: {
        id: { in: [seedContext.ownerUserId, seedContext.memberUserId] },
      },
    });
  });

  it("creates a group invitation as OWNER", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const request = new Request("http://localhost/api/split-groups/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `invitee-${Date.now()}@example.com`,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(201);
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveProperty("token");

    const invite = await prisma.splitGroupInvitation.findFirst({
      where: { id: payload.data.id },
    });

    expect(invite).not.toBeNull();
    expect(invite?.status).toBe("PENDING");
  });

  it("blocks MEMBER from creating invitations", async () => {
    (auth as jest.Mock).mockResolvedValue({
      userId: seedContext.memberClerkId,
    });

    const request = new Request("http://localhost/api/split-groups/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `invitee-${Date.now()}@example.com`,
      }),
    });

    const response = await POST(request, {
      params: { groupId: seedContext.groupId },
    });
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.success).toBe(false);
  });

  it("resets role to MEMBER when re-inviting a former owner", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const invitee = await prisma.user.findUnique({
      where: { id: seedContext.memberUserId },
      select: { email: true },
    });
    if (!invitee?.email) {
      throw new Error("Expected invitee email");
    }

    const group = await prisma.splitGroup.create({
      data: {
        name: `Grupo Reinvite ${Date.now()}`,
        icon: "home",
        createdByUserId: seedContext.ownerUserId,
        members: {
          create: [
            {
              userId: seedContext.ownerUserId,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: seedContext.memberUserId,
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
      const request = new Request("http://localhost/api/split-groups/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: invitee.email,
        }),
      });

      const response = await POST(request, {
        params: { groupId: group.id },
      });
      if (!response) {
        throw new Error("Expected response to be defined");
      }

      const payload = await response.json();
      expect(response.status).toBe(201);
      expect(payload.success).toBe(true);

      const reinstatedMember = await prisma.splitGroupMember.findFirst({
        where: {
          groupId: group.id,
          userId: seedContext.memberUserId,
        },
        select: {
          role: true,
          status: true,
          leftAt: true,
        },
      });

      expect(reinstatedMember?.status).toBe("INVITED");
      expect(reinstatedMember?.role).toBe("MEMBER");
      expect(reinstatedMember?.leftAt).toBeNull();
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

  it("transfers ownership when owner leaves and selects a new owner", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const group = await prisma.splitGroup.create({
      data: {
        name: `Grupo Transfer ${Date.now()}`,
        icon: "home",
        createdByUserId: seedContext.ownerUserId,
        members: {
          create: [
            {
              userId: seedContext.ownerUserId,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
            {
              userId: seedContext.memberUserId,
              role: "MEMBER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          ],
        },
      },
    });

    try {
      const request = new Request("http://localhost/api/split-groups/members", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: seedContext.ownerUserId,
          nextOwnerUserId: seedContext.memberUserId,
        }),
      });

      const response = await DELETE(request, { params: { groupId: group.id } });
      if (!response) {
        throw new Error("Expected response to be defined");
      }

      const payload = await response.json();
      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);

      const members = await prisma.splitGroupMember.findMany({
        where: { groupId: group.id },
        select: { userId: true, role: true, status: true },
      });

      const owner = members.find(
        member => member.userId === seedContext.ownerUserId
      );
      const promoted = members.find(
        member => member.userId === seedContext.memberUserId
      );

      expect(owner?.status).toBe("LEFT");
      expect(owner?.role).toBe("MEMBER");
      expect(promoted?.role).toBe("OWNER");
      expect(promoted?.status).toBe("ACTIVE");
    } finally {
      await prisma.splitGroupMember.deleteMany({
        where: { groupId: group.id },
      });
      await prisma.splitGroup.delete({ where: { id: group.id } });
    }
  });

  it("allows the last owner to leave when no active replacement exists", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const group = await prisma.splitGroup.create({
      data: {
        name: `Grupo Solo ${Date.now()}`,
        icon: "home",
        createdByUserId: seedContext.ownerUserId,
        members: {
          create: {
            userId: seedContext.ownerUserId,
            role: "OWNER",
            status: "ACTIVE",
            defaultWeight: 1,
          },
        },
      },
    });

    try {
      const request = new Request("http://localhost/api/split-groups/members", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: seedContext.ownerUserId,
        }),
      });

      const response = await DELETE(request, { params: { groupId: group.id } });
      if (!response) {
        throw new Error("Expected response to be defined");
      }

      const payload = await response.json();
      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);

      const owner = await prisma.splitGroupMember.findFirst({
        where: { groupId: group.id, userId: seedContext.ownerUserId },
        select: { status: true, role: true },
      });

      expect(owner?.status).toBe("LEFT");
      expect(owner?.role).toBe("MEMBER");
    } finally {
      await prisma.splitGroupMember.deleteMany({
        where: { groupId: group.id },
      });
      await prisma.splitGroup.delete({ where: { id: group.id } });
    }
  });

  it("blocks the last owner from leaving when pending invitations exist", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.ownerClerkId });

    const group = await prisma.splitGroup.create({
      data: {
        name: `Grupo Convite Pendente ${Date.now()}`,
        icon: "home",
        createdByUserId: seedContext.ownerUserId,
        members: {
          create: {
            userId: seedContext.ownerUserId,
            role: "OWNER",
            status: "ACTIVE",
            defaultWeight: 1,
          },
        },
      },
    });

    try {
      await prisma.splitGroupInvitation.create({
        data: {
          groupId: group.id,
          email: `pending-${Date.now()}@example.com`,
          token: `pending-token-${Date.now()}`,
          invitedByUserId: seedContext.ownerUserId,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          status: "PENDING",
        },
      });

      const request = new Request("http://localhost/api/split-groups/members", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: seedContext.ownerUserId,
        }),
      });

      const response = await DELETE(request, { params: { groupId: group.id } });
      if (!response) {
        throw new Error("Expected response to be defined");
      }

      const payload = await response.json();
      expect(response.status).toBe(400);
      expect(payload.success).toBe(false);
      expect(payload.error).toBe("Não é possível sair com convites pendentes");

      const owner = await prisma.splitGroupMember.findFirst({
        where: { groupId: group.id, userId: seedContext.ownerUserId },
        select: { status: true, role: true },
      });

      expect(owner?.status).toBe("ACTIVE");
      expect(owner?.role).toBe("OWNER");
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
