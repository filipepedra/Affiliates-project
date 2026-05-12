/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";
import { GET } from "./route";
import { requireAdmin } from "@/lib/admin/utils";
import { listAdminTellerAgentConversations } from "@/lib/admin/teller-agent-conversations";
import { captureServerException } from "@/lib/telemetry/server-exception";

jest.mock("@/lib/admin/utils", () => ({
  requireAdmin: jest.fn(),
}));

jest.mock("@/lib/admin/teller-agent-conversations", () => ({
  listAdminTellerAgentConversations: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

const requireAdminMock = requireAdmin as jest.Mock;
const listMock = listAdminTellerAgentConversations as jest.Mock;
const captureMock = captureServerException as jest.Mock;

function request(url: string) {
  return new NextRequest(url);
}

describe("GET /api/admin/teller-agent/conversations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    requireAdminMock.mockResolvedValue({ admin: { id: "admin-1" } });
    listMock.mockResolvedValue({
      conversations: [],
      pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 },
      filters: { periodDays: 90, search: "", userId: "", threadId: "" },
    });
  });

  it("returns existing admin denial for non-admin users", async () => {
    requireAdminMock.mockResolvedValue({
      error: new NextResponse("Forbidden: Admin access required", {
        status: 403,
      }),
    });

    const response = await GET(
      request("http://localhost/api/admin/teller-agent/conversations")
    );

    expect(response.status).toBe(403);
    expect(listMock).not.toHaveBeenCalled();
  });

  it("defaults to 90 days and 50 conversations per page", async () => {
    const response = await GET(
      request("http://localhost/api/admin/teller-agent/conversations")
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(listMock).toHaveBeenCalledWith({
      page: 1,
      periodDays: 90,
      search: "",
      userId: "",
      threadId: "",
    });
    expect(body.data.pagination.pageSize).toBe(50);
  });

  it("passes period, user search, selected user ID, thread ID, and pagination filters", async () => {
    await GET(
      request(
        "http://localhost/api/admin/teller-agent/conversations?page=2&periodDays=7&search=ana&userId=user-1&threadId=thread-1"
      )
    );

    expect(listMock).toHaveBeenCalledWith({
      page: 2,
      periodDays: 7,
      search: "ana",
      userId: "user-1",
      threadId: "thread-1",
    });
  });

  it("returns a Portuguese 400 error for invalid filters", async () => {
    const response = await GET(
      request(
        "http://localhost/api/admin/teller-agent/conversations?page=0&periodDays=5"
      )
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe(
      "Filtros inválidos para listar conversas da Teller."
    );
    expect(listMock).not.toHaveBeenCalled();
  });

  it("bounds string filter lengths", async () => {
    const response = await GET(
      request(
        `http://localhost/api/admin/teller-agent/conversations?threadId=${"a".repeat(257)}`
      )
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe(
      "Filtros inválidos para listar conversas da Teller."
    );
    expect(listMock).not.toHaveBeenCalled();
  });

  it("captures failures and returns a Portuguese 500 response", async () => {
    const error = new Error("database down");
    listMock.mockRejectedValue(error);

    const response = await GET(
      request("http://localhost/api/admin/teller-agent/conversations?page=2")
    );
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe(
      "Não consegui carregar as conversas da Teller agora."
    );
    expect(captureMock).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        sentry: expect.objectContaining({
          tags: {
            "api.failure_code": "admin_teller_agent_conversations_list_failure",
          },
        }),
      })
    );
  });
});
