/** @jest-environment node */

import { requireUser } from "./auth-helpers";
import { auth, clerkClient, verifyToken } from "@clerk/nextjs/server";

const mockClerkApi = {
  sessions: {
    getSession: jest.fn(),
  },
};

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
  verifyToken: jest.fn(),
  clerkClient: jest.fn(() => Promise.resolve(mockClerkApi)),
}));

jest.mock("next/headers", () => ({
  headers: jest.fn(() => new Headers()),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));
const { prisma } = jest.requireMock("@/lib/prisma");

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));
const { captureServerException } = jest.requireMock(
  "@/lib/telemetry/server-exception"
);

describe("requireUser", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CLERK_SECRET_KEY = "sk_test_fake";
    (auth as jest.Mock).mockResolvedValue({ userId: "user_web" });
    (clerkClient as unknown as jest.Mock).mockResolvedValue(mockClerkApi);
    prisma.user.findUnique.mockResolvedValue({
      id: "db-user-1",
      clerkId: "user_web",
      email: "user@test.com",
      name: "User",
      cpf: "12345678900",
    });
  });

  it("returns user via web session channel", async () => {
    const result = await requireUser({
      request: new Request("http://localhost/api/accounts"),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(false);
    if ("error" in result) {
      throw new Error("Expected authenticated user");
    }
    expect(result.channel).toBe("web_session");
    expect(result.user.id).toBe("db-user-1");
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it("accepts mobile bearer token with teller_bridge claim", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: {
        sub: "user_mobile",
        teller_bridge: true,
      },
    });

    await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer valid",
        },
      }),
      routeGroup: "accounts",
    });

    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clerkId: "user_mobile" },
      })
    );
  });

  it("accepts mobile bearer token with sid/sub session shape when teller_bridge is true", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: {
        sub: "user_mobile",
        sid: "sess_123",
        teller_bridge: true,
      },
    });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer valid",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(false);
    expect(mockClerkApi.sessions.getSession).not.toHaveBeenCalled();
  });

  it("resolves user id from session id when subject is not a user id", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: {
        sub: "sess_123",
        sid: "sess_123",
        teller_bridge: true,
      },
    });
    mockClerkApi.sessions.getSession.mockResolvedValue({
      id: "sess_123",
      userId: "user_from_session",
    });

    await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer valid",
        },
      }),
      routeGroup: "accounts",
    });

    expect(mockClerkApi.sessions.getSession).toHaveBeenCalledWith("sess_123");
    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clerkId: "user_from_session" },
      })
    );
  });

  it("returns 401 when no credentials are provided", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts"),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
  });

  it("returns 401 when authorization header is malformed", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Token abc",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
  });

  it("returns 401 when token verification throws for malformed token", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockRejectedValue(new Error("jwt malformed"));

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer malformed",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
  });

  it("returns 401 when token is expired", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      errors: [{ code: "token_expired", message: "Token expired" }],
    });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer expired",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
    expect(captureServerException).not.toHaveBeenCalled();
  });

  it("returns 403 when token is missing bridge claim", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_mobile" },
    });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer no_claim",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(403);
    }
  });

  it("returns 500 when server config is missing", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    delete process.env.CLERK_SECRET_KEY;

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer missing_server_config",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(500);
    }
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        source: "api-route",
        feature: "auth",
        route: "accounts",
      })
    );
  });

  it("returns 403 when teller bridge claim exists but subject is missing", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { teller_bridge: true },
    });

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer no_sub",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(403);
    }
  });

  it("returns 403 when session user resolution fails", async () => {
    (auth as jest.Mock).mockResolvedValue({ userId: null });
    (verifyToken as jest.Mock).mockResolvedValue({
      data: {
        sub: "session_fallback_subject",
        sid: "sess_123",
        teller_bridge: true,
      },
    });
    mockClerkApi.sessions.getSession.mockRejectedValueOnce(
      new Error("session lookup failed")
    );

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts", {
        headers: {
          Authorization: "Bearer session_lookup_failure",
        },
      }),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(403);
    }
  });

  it("returns 401 when local user does not exist", async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts"),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
  });

  it("returns 401 when auth resolver hits unexpected exception", async () => {
    prisma.user.findUnique.mockRejectedValueOnce(new Error("db down"));

    const result = await requireUser({
      request: new Request("http://localhost/api/accounts"),
      routeGroup: "accounts",
    });

    expect("error" in result).toBe(true);
    if ("error" in result) {
      expect(result.error.status).toBe(401);
    }
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        route: "accounts",
        sentry: expect.objectContaining({
          tags: expect.objectContaining({
            "auth.failure_code": "auth_resolver_exception",
          }),
        }),
      })
    );
  });

  it("sanitizes URL-derived route groups before telemetry tagging", async () => {
    prisma.user.findUnique.mockRejectedValueOnce(new Error("db down"));

    const result = await requireUser({
      request: new Request("http://localhost/api/%3Cscript%3E/profile"),
    });

    expect("error" in result).toBe(true);
    expect(captureServerException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        route: "unknown",
      })
    );
  });
});
