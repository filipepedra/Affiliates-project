/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin } from "@/lib/admin/utils";
import {
  getAdminTellerAgentConversationDetail,
  recordAdminTellerAgentConversationAccessAudit,
} from "@/lib/admin/teller-agent-conversations";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@/lib/admin/teller-agent-conversations", () => ({
  ADMIN_TELLER_AGENT_CONVERSATION_DEFAULT_MESSAGE_LIMIT: 50,
  ADMIN_TELLER_AGENT_CONVERSATION_MAX_MESSAGE_LIMIT: 200,
  getAdminTellerAgentConversationDetail: jest.fn(),
  recordAdminTellerAgentConversationAccessAudit: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const requireAdminMock = requireAdmin as jest.Mock;
const detailMock = getAdminTellerAgentConversationDetail as jest.Mock;
const auditMock = recordAdminTellerAgentConversationAccessAudit as jest.Mock;
const captureMock = captureServerException as jest.Mock;

function request() {
  return new NextRequest(
    "http://localhost/api/admin/teller-agent/conversations/thread-1"
  );
}

describe("GET /api/admin/teller-agent/conversations/[threadId]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    requireAdminMock.mockResolvedValue({ admin: { id: "admin-1" } });
    auditMock.mockResolvedValue(undefined);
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
      pagination: { limit: 50, hasMore: false, nextBeforeMessageId: null },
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
    expect(detailMock).toHaveBeenCalledWith("thread-1", {
      beforeMessageId: undefined,
      limit: 50,
    });
    expect(auditMock).toHaveBeenCalledWith({
      adminUserId: "admin-1",
      targetUserId: "user-1",
      threadId: "thread-1",
      beforeMessageId: undefined,
      messageLimit: 50,
      returnedMessageCount: 2,
      hasMore: false,
      ipAddress: null,
      userAgent: null,
      requestId: null,
    });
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
    expect(auditMock).not.toHaveBeenCalled();
  });

  it("bounds thread ID length before querying", async () => {
    const response = await GET(request(), {
      params: { threadId: "a".repeat(257) },
    });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.error).toBe("Conversa da Teller não encontrada.");
    expect(detailMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it("passes validated pagination parameters", async () => {
    detailMock.mockResolvedValue({
      threadId: "thread-1",
      userId: "user-1",
      userName: "Ana",
      userEmail: "ana@example.com",
      title: "Nova conversa",
      createdAt: "2026-05-01T10:00:00.000Z",
      updatedAt: "2026-05-01T10:01:00.000Z",
      messages: [],
      pagination: { limit: 50, hasMore: true, nextBeforeMessageId: "m-older" },
    });

    const response = await GET(
      new NextRequest(
        "http://localhost/api/admin/teller-agent/conversations/thread-1?beforeMessageId=m-10&limit=50"
      ),
      { params: { threadId: "thread-1" } }
    );

    expect(response.status).toBe(200);
    expect(detailMock).toHaveBeenCalledWith("thread-1", {
      beforeMessageId: "m-10",
      limit: 50,
    });
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        beforeMessageId: "m-10",
        messageLimit: 50,
        ipAddress: null,
        userAgent: null,
        requestId: null,
      })
    );
  });

  it("captures audit failures and returns a Portuguese 500 response", async () => {
    const error = new Error("audit down");
    detailMock.mockResolvedValue({
      threadId: "thread-1",
      userId: "user-1",
      userName: "Ana",
      userEmail: "ana@example.com",
      title: "Nova conversa",
      createdAt: "2026-05-01T10:00:00.000Z",
      updatedAt: "2026-05-01T10:01:00.000Z",
      messages: [],
      pagination: { limit: 50, hasMore: false, nextBeforeMessageId: null },
    });
    auditMock.mockRejectedValue(error);

    const response = await GET(request(), { params: { threadId: "thread-1" } });
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe(
      "Não consegui carregar a conversa da Teller agora."
    );
    expect(captureMock).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        sentry: expect.objectContaining({
          tags: {
            "api.failure_code": "admin_teller_agent_conversation_audit_failure",
          },
        }),
      })
    );
  });

  it("captures failures and returns a Portuguese 500 response", async () => {
    const error = new Error("database down");
    detailMock.mockRejectedValue(error);

    const response = await GET(request(), { params: { threadId: "thread-1" } });
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe(
      "Não consegui carregar a conversa da Teller agora."
    );
    expect(captureMock).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        sentry: expect.objectContaining({
          tags: {
            "api.failure_code":
              "admin_teller_agent_conversation_detail_failure",
          },
        }),
      })
    );
  });
});
