import { POST } from "./route";
import { currentUser } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

jest.mock("@clerk/nextjs/server", () => ({
  currentUser: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      upsert: jest.fn(),
    },
  },
}));

jest.mock("@/lib/serializers", () => ({
  serializeUser: (input: unknown) => input,
}));

describe("POST /api/users/setup", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (currentUser as jest.Mock).mockResolvedValue({
      id: "clerk_user_1",
      emailAddresses: [{ emailAddress: "user@example.com" }],
      fullName: "User Test",
      imageUrl: "https://example.com/avatar.png",
    });
  });

  it("returns 400 when cpf has invalid check digits", async () => {
    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "062.269.739-93",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("returns 400 when cpf format is invalid", async () => {
    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "5299822472",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("returns 401 when user is not authenticated", async () => {
    (currentUser as jest.Mock).mockResolvedValueOnce(null);

    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "529.982.247-25",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(401);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("upserts user when cpf is valid", async () => {
    (prisma.user.upsert as jest.Mock).mockResolvedValue({
      id: "user_1",
      clerkId: "clerk_user_1",
      email: "user@example.com",
      name: "User Test",
      imageUrl: "https://example.com/avatar.png",
      imageUrlSyncedAt: new Date("2026-03-16T00:00:00.000Z"),
      cpf: "529.982.247-25",
      createdAt: new Date("2026-03-16T00:00:00.000Z"),
      updatedAt: new Date("2026-03-16T00:00:00.000Z"),
      accessLevel: "USER",
      monthStartDay: 1,
    });

    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "529.982.247-25",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(prisma.user.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          cpf: "52998224725",
        }),
        create: expect.objectContaining({
          cpf: "52998224725",
        }),
      })
    );
  });

  it("forwards valid monthStartDay", async () => {
    (prisma.user.upsert as jest.Mock).mockResolvedValue({
      id: "user_1",
      clerkId: "clerk_user_1",
      email: "user@example.com",
      name: "User Test",
      cpf: "52998224725",
    });

    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "529.982.247-25",
        monthStartDay: 10,
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          monthStartDay: 10,
        }),
        create: expect.objectContaining({
          monthStartDay: 10,
        }),
      })
    );
  });

  it("returns 400 when monthStartDay is invalid", async () => {
    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "529.982.247-25",
        monthStartDay: 29,
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it("does not send monthStartDay when omitted", async () => {
    (prisma.user.upsert as jest.Mock).mockResolvedValue({
      id: "user_1",
      clerkId: "clerk_user_1",
      email: "user@example.com",
      name: "User Test",
      cpf: "52998224725",
    });

    const request = new Request("http://localhost/api/users/setup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cpf: "529.982.247-25",
      }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.not.objectContaining({
          monthStartDay: expect.anything(),
        }),
        create: expect.not.objectContaining({
          monthStartDay: expect.anything(),
        }),
      })
    );
  });
});
