import { POST } from "./route";
import { currentUser } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { deleteUserData } from "@/lib/delete-user";

jest.mock("@clerk/nextjs/server", () => ({
  currentUser: jest.fn(),
}));

jest.mock("@prisma/client", () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    clientVersion: string;
    constructor(
      message: string,
      { code, clientVersion }: { code: string; clientVersion: string }
    ) {
      super(message);
      this.name = "PrismaClientKnownRequestError";
      this.code = code;
      this.clientVersion = clientVersion;
    }
  }
  return { Prisma: { PrismaClientKnownRequestError } };
});

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      upsert: jest.fn(),
      findFirst: jest.fn(),
    },
  },
}));

jest.mock("@/lib/delete-user", () => ({
  deleteUserData: jest.fn(),
}));

jest.mock("@/lib/serializers", () => ({
  serializeUser: (input: unknown) => input,
}));

const mockedDeleteUserData = deleteUserData as jest.Mock;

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

  describe("P2002 orphan cleanup", () => {
    const VALID_CPF = "529.982.247-25";
    const VALID_CPF_NORMALIZED = "52998224725";

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Prisma } = require("@prisma/client") as {
      Prisma: {
        PrismaClientKnownRequestError: new (
          msg: string,
          opts: { code: string; clientVersion: string }
        ) => Error & { code: string };
      };
    };
    function makeP2002() {
      return new Prisma.PrismaClientKnownRequestError(
        "Unique constraint failed",
        { code: "P2002", clientVersion: "5.0.0" }
      );
    }

    function buildRequest() {
      return new Request("http://localhost/api/users/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cpf: VALID_CPF }),
      });
    }

    it("cleans up orphan and retries upsert when email and cpf both match", async () => {
      const orphan = {
        id: "old-id",
        clerkId: "clerk_old",
        email: "user@example.com",
        cpf: VALID_CPF_NORMALIZED,
      };
      const newUser = {
        id: "new-id",
        clerkId: "clerk_user_1",
        email: "user@example.com",
        cpf: VALID_CPF_NORMALIZED,
      };

      (prisma.user.upsert as jest.Mock)
        .mockRejectedValueOnce(makeP2002())
        .mockResolvedValueOnce(newUser);
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(orphan);
      mockedDeleteUserData.mockResolvedValue(undefined);

      const response = await POST(buildRequest());

      expect(response.status).toBe(200);
      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          OR: [
            { email: "user@example.com" },
            { cpf: VALID_CPF_NORMALIZED },
          ],
        },
      });
      expect(mockedDeleteUserData).toHaveBeenCalledWith("clerk_old");
      expect(prisma.user.upsert).toHaveBeenCalledTimes(2);
    });

    it("returns 500 and skips cleanup when orphan email does not match", async () => {
      const orphan = {
        id: "other-id",
        clerkId: "clerk_other",
        email: "other@example.com",
        cpf: VALID_CPF_NORMALIZED,
      };

      (prisma.user.upsert as jest.Mock).mockRejectedValue(makeP2002());
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(orphan);

      const response = await POST(buildRequest());

      expect(response.status).toBe(500);
      expect(mockedDeleteUserData).not.toHaveBeenCalled();
    });

    it("returns 500 and skips cleanup when no orphan is found", async () => {
      (prisma.user.upsert as jest.Mock).mockRejectedValue(makeP2002());
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);

      const response = await POST(buildRequest());

      expect(response.status).toBe(500);
      expect(mockedDeleteUserData).not.toHaveBeenCalled();
    });
  });
});
