/** @jest-environment node */

import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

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

describeIfDb("POST /api/split-groups/[groupId]/members", () => {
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
        icon: "GC",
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
});
