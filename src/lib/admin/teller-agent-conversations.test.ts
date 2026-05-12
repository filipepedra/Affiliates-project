import {
  extractDisplayableMastraMessageParts,
  extractDisplayableMastraMessageText,
  getAdminTellerAgentConversationDetail,
  listAdminTellerAgentConversations,
} from "./teller-agent-conversations";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRawUnsafe: jest.fn(),
  },
}));

const queryMock = prisma.$queryRawUnsafe as jest.Mock;

describe("admin Teller Agent conversations helper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("scopes list queries to current-format Teller Agent resources and excludes legacy threads", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations();

    const listSql = queryMock.mock.calls[0][0] as string;
    expect(listSql).toContain(`JOIN "User" u ON t."resourceId" = $2 || u.id`);
    expect(listSql).toContain(`t.id <> $3 || u.id`);
    expect(listSql).toContain("LEFT JOIN LATERAL");
    expect(listSql).toContain("LIMIT $4 OFFSET $5");
    expect(queryMock.mock.calls[0].slice(1)).toEqual([
      expect.any(Date),
      "teller-agent-chat:",
      "teller-agent:",
      50,
      0,
    ]);
  });

  it("filters list queries by exact user ID when provided", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations({ userId: "user-1" });

    const listSql = queryMock.mock.calls[0][0] as string;
    expect(listSql).toContain("u.id = $4");
    expect(listSql).toContain("LIMIT $5 OFFSET $6");
    expect(queryMock.mock.calls[0].slice(1)).toEqual([
      expect.any(Date),
      "teller-agent-chat:",
      "teller-agent:",
      "user-1",
      50,
      0,
    ]);
  });

  it("escapes wildcard characters in user search filters", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations({ search: "ana_%\\finance" });

    const listSql = queryMock.mock.calls[0][0] as string;
    expect(listSql).toContain("u.name ILIKE $4 ESCAPE '\\'");
    expect(listSql).toContain("u.email ILIKE $4 ESCAPE '\\'");
    expect(queryMock.mock.calls[0][4]).toBe("%ana\\_\\%\\\\finance%");
  });

  it("parses plain text and Mastra JSON text content", () => {
    expect(extractDisplayableMastraMessageText("olá")).toBe("olá");
    expect(
      extractDisplayableMastraMessageText(
        JSON.stringify({
          format: 2,
          content: "resumo",
          parts: [{ type: "text", text: "detalhe" }],
        })
      )
    ).toBe("detalhe");
  });

  it("keeps reasoning and tool parts while excluding them from displayable text", () => {
    const content = {
      parts: [
        { type: "reasoning", text: "raciocínio", state: "done" },
        {
          type: "tool-get_user_data",
          state: "output-available",
          input: { sql: "SELECT *" },
          output: { rows: 1 },
        },
        { type: "text", text: "mostrar" },
      ],
    };

    expect(extractDisplayableMastraMessageText(content)).toBe("mostrar");
    expect(extractDisplayableMastraMessageParts(content)).toEqual([
      { type: "reasoning", text: "raciocínio", state: "done" },
      {
        type: "tool-get_user_data",
        state: "output-available",
        toolCallId: undefined,
        input: { sql: "SELECT *" },
        output: { rows: 1 },
        errorText: undefined,
      },
      { type: "text", text: "mostrar" },
    ]);
  });

  it("extracts tool invocation names, parameters, and results", () => {
    const content = {
      parts: [
        {
          type: "tool-invocation",
          toolInvocation: {
            toolName: "get_user_data",
            toolCallId: "call-1",
            state: "result",
            args: { question: "gastos" },
            result: { rows: 2 },
          },
        },
      ],
    };

    expect(extractDisplayableMastraMessageParts(content)).toEqual([
      {
        type: "tool-get_user_data",
        state: "output-available",
        toolCallId: "call-1",
        input: { question: "gastos" },
        output: { rows: 2 },
        errorText: undefined,
      },
    ]);
  });

  it("returns latest user preview and message counts", async () => {
    queryMock
      .mockResolvedValueOnce([
        {
          threadId: "thread-1",
          userId: "user-1",
          userName: "Ana",
          userEmail: "ana@example.com",
          title: "",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
          updatedAt: new Date("2026-05-01T10:01:00.000Z"),
          latestActivityAt: new Date("2026-05-01T10:02:00.000Z"),
          messageCount: 3n,
          userMessageCount: 2n,
          lastUserMessageContent: JSON.stringify({
            parts: [{ type: "text", text: "Qual meu saldo?" }],
          }),
        },
      ])
      .mockResolvedValueOnce([{ total: 1n }]);

    const result = await listAdminTellerAgentConversations();

    expect(result.conversations[0]).toMatchObject({
      title: "Nova conversa",
      messageCount: 3,
      userMessageCount: 2,
      lastUserMessagePreview: "Qual meu saldo?",
    });
  });

  it("scopes detail queries to the selected current-format Teller Agent thread", async () => {
    queryMock
      .mockResolvedValueOnce([
        {
          threadId: "thread-1",
          userId: "user-1",
          userName: null,
          userEmail: "u@example.com",
          title: "Conversa",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
          updatedAt: new Date("2026-05-01T10:01:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([]);

    await getAdminTellerAgentConversationDetail("thread-1");

    const threadSql = queryMock.mock.calls[0][0] as string;
    expect(threadSql).toContain(`JOIN "User" u ON t."resourceId" = $2 || u.id`);
    expect(threadSql).toContain(`AND t."resourceId" = $2 || u.id`);
    expect(threadSql).toContain(`AND t.id <> $3 || u.id`);
    expect(queryMock.mock.calls[0].slice(1)).toEqual([
      "thread-1",
      "teller-agent-chat:",
      "teller-agent:",
    ]);

    const messagesSql = queryMock.mock.calls[1][0] as string;
    expect(messagesSql).toContain(`"resourceId" = $3 || $2`);
    expect(messagesSql).toContain("role IN ('user', 'assistant')");
    expect(messagesSql).toContain("LIMIT $4");
    expect(queryMock.mock.calls[1].slice(1)).toEqual([
      "thread-1",
      "user-1",
      "teller-agent-chat:",
      200,
    ]);
  });

  it("returns chronological user and assistant text messages for detail", async () => {
    queryMock
      .mockResolvedValueOnce([
        {
          threadId: "thread-1",
          userId: "user-1",
          userName: null,
          userEmail: "u@example.com",
          title: "Conversa",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
          updatedAt: new Date("2026-05-01T10:01:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "m1",
          role: "user",
          content: "Oi",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
        {
          id: "m2",
          role: "assistant",
          content: JSON.stringify({
            parts: [
              { type: "reasoning", text: "Vou consultar.", state: "done" },
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: { query: "SELECT 1" },
                output: { rows: 1 },
              },
              { type: "text", text: "Olá" },
            ],
          }),
          createdAt: new Date("2026-05-01T10:01:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages).toEqual([
      {
        id: "m1",
        role: "user",
        text: "Oi",
        parts: [{ type: "text", text: "Oi" }],
        createdAt: "2026-05-01T10:00:00.000Z",
      },
      {
        id: "m2",
        role: "assistant",
        text: "Olá",
        parts: [
          { type: "reasoning", text: "Vou consultar.", state: "done" },
          {
            type: "tool-get_user_data",
            state: "output-available",
            toolCallId: undefined,
            input: { query: "SELECT 1" },
            output: { rows: 1 },
            errorText: undefined,
          },
          { type: "text", text: "Olá" },
        ],
        createdAt: "2026-05-01T10:01:00.000Z",
      },
    ]);
  });
});
