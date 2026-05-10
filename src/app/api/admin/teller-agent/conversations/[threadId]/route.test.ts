/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin } from "@/lib/admin/utils";
import { getAdminTellerAgentConversationDetail } from "@/lib/admin/teller-agent-conversations";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@/lib/admin/teller-agent-conversations", () => ({
  getAdminTellerAgentConversationDetail: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const requireAdminMock = requireAdmin as jest.Mock;
const detailMock = getAdminTellerAgentConversationDetail as jest.Mock;

function request() {
  return new NextRequest(
    "http://localhost/api/admin/teller-agent/conversations/thread-1"
  );
}

describe("GET /api/admin/teller-agent/conversations/[threadId]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    requireAdminMock.mockResolvedValue({ admin: { id: "admin-1" } });
  });

  it("returns existing admin denial for non-admin users", async () => {
    requireAdminMock.mockResolvedValue({
      error: new NextResponse("Forbidden: Admin access required", {
        status: 403,
      }),
    });

    const response = await GET(request(), { params: { threadId: "thread-1" } });

    expect(response.status).toBe(403);
    expect(detailMock).not.toHaveBeenCalled();
  });

  it("returns chronological user and assistant text messages", async () => {
    detailMock.mockResolvedValue({
      threadId: "thread-1",
      userId: "user-1",
      userName: "Ana",
      userEmail: "ana@example.com",
      title: "Nova conversa",
      createdAt: "2026-05-01T10:00:00.000Z",
      updatedAt: "2026-05-01T10:01:00.000Z",
      messages: [
        {
          id: "m1",
          role: "user",
          text: "Oi",
          createdAt: "2026-05-01T10:00:00.000Z",
        },
        {
          id: "m2",
          role: "assistant",
          text: "Olá",
          createdAt: "2026-05-01T10:01:00.000Z",
        },
      ],
    });

    const response = await GET(request(), { params: { threadId: "thread-1" } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(
      body.data.messages.map((message: { text: string }) => message.text)
    ).toEqual(["Oi", "Olá"]);
  });

  it("returns a safe 404 for missing or out-of-scope threads", async () => {
    detailMock.mockResolvedValue(null);

    const response = await GET(request(), { params: { threadId: "legacy" } });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.error).toBe("Conversa da Teller não encontrada.");
  });
});
