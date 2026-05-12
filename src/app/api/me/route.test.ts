/** @jest-environment node */

import { GET } from "./route";
import { requireUser } from "@/lib/auth-helpers";
import { isMeRateLimited } from "./rate-limit-state";

jest.mock("@/lib/auth-helpers", () => ({
  requireUser: jest.fn(),
}));

jest.mock("./rate-limit-state", () => ({
  isMeRateLimited: jest.fn().mockReturnValue(false),
}));

describe("GET /api/me", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the authenticated backend identity", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: {
        id: "user_db_1",
        clerkId: "user_clerk_1",
        email: "reviewuseteller@gmail.com",
      },
      channel: "web_session",
    });

    const request = new Request("http://localhost/api/me");
    const response = await GET(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      user: {
        clerkId: "user_clerk_1",
      },
    });
    expect(requireUser).toHaveBeenCalledWith({
      request,
      routeGroup: "me",
    });
  });

  it("returns 500 when clerkId is missing", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user_db_1", clerkId: null, email: "x@x.com" },
      channel: "web_session",
    });

    const response = await GET(new Request("http://localhost/api/me"));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "identity_missing",
    });
  });

  it("returns 429 when rate limit is exceeded", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      user: { id: "user_db_1", clerkId: "user_clerk_1", email: "x@x.com" },
      channel: "web_session",
    });
    (isMeRateLimited as jest.Mock).mockReturnValueOnce(true);

    const response = await GET(new Request("http://localhost/api/me"));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({ error: "rate_limited" });
  });

  it("returns the auth error from requireUser", async () => {
    (requireUser as jest.Mock).mockResolvedValue({
      error: new Response("Não autorizado", { status: 401 }),
    });

    const response = await GET(new Request("http://localhost/api/me"));

    expect(response.status).toBe(401);
    await expect(response.text()).resolves.toBe("Não autorizado");
  });

  it("propagates unknown_user JSON contract consumed by mobile-bridge", async () => {
    // Producer-side: requireUser builds the NextResponse.json shape that the
    // mobile-bridge page (`src/app/mobile-bridge/page.tsx`) inspects via
    // `body.error === "unknown_user"` to trigger the /welcome onboarding.
    (requireUser as jest.Mock).mockResolvedValue({
      error: new Response(JSON.stringify({ error: "unknown_user" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    });

    const response = await GET(new Request("http://localhost/api/me"));

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({ error: "unknown_user" });
  });
});
