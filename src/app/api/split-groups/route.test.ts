/** @jest-environment node */

import { GET } from "./route";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
}));

type SeedContext = {
  userId: string;
  clerkId: string;
  activeGroupId: string;
  deletedGroupId: string;
};

const seedContext: SeedContext = {
  userId: "",
  clerkId: "",
  activeGroupId: "",
  deletedGroupId: "",
};

describeIfDb("GET /api/split-groups", () => {
  beforeAll(async () => {
    seedContext.clerkId = `clerk_groups_${Date.now()}`;

    const user = await prisma.user.create({
      data: {
        clerkId: seedContext.clerkId,
        email: `groups-${Date.now()}@example.com`,
        cpf: `666666666${Math.floor(Math.random() * 1000)}`,
        name: "Groups User",
      },
    });

    seedContext.userId = user.id;

    const [activeGroup, deletedGroup] = await prisma.$transaction([
      prisma.splitGroup.create({
        data: {
          name: "Grupo Ativo",
          icon: "GA",
          createdByUserId: user.id,
          members: {
            create: {
              userId: user.id,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          },
        },
      }),
      prisma.splitGroup.create({
        data: {
          name: "Grupo Removido",
          icon: "GR",
          createdByUserId: user.id,
          deletedAt: new Date(),
          members: {
            create: {
              userId: user.id,
              role: "OWNER",
              status: "ACTIVE",
              defaultWeight: 1,
            },
          },
        },
      }),
    ]);

    seedContext.activeGroupId = activeGroup.id;
    seedContext.deletedGroupId = deletedGroup.id;

    (auth as jest.Mock).mockResolvedValue({ userId: seedContext.clerkId });
  });

  afterAll(async () => {
    await prisma.splitGroupMember.deleteMany({
      where: {
        groupId: {
          in: [seedContext.activeGroupId, seedContext.deletedGroupId],
        },
      },
    });
    await prisma.splitGroup.deleteMany({
      where: {
        id: { in: [seedContext.activeGroupId, seedContext.deletedGroupId] },
      },
    });
    await prisma.user.deleteMany({
      where: { id: seedContext.userId },
    });
  });

  it("filters out soft-deleted groups", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/split-groups")
    );
    if (!response) {
      throw new Error("Expected response to be defined");
    }
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);

    const groupIds = payload.data.map((group: { id: string }) => group.id);
    expect(groupIds).toContain(seedContext.activeGroupId);
    expect(groupIds).not.toContain(seedContext.deletedGroupId);
  });
});
