jest.mock("@prisma/client", () => {
  const buildSql = (
    strings: TemplateStringsArray | string[],
    ...values: unknown[]
  ) => {
    const flattenedStrings: string[] = [strings[0] ?? ""];
    const flattenedValues: unknown[] = [];

    values.forEach((value, index) => {
      if (
        value &&
        typeof value === "object" &&
        "strings" in value &&
        "values" in value
      ) {
        const nested = value as { strings: string[]; values: unknown[] };
        flattenedStrings[flattenedStrings.length - 1] +=
          nested.strings[0] ?? "";
        nested.values.forEach((nestedValue, nestedIndex) => {
          flattenedValues.push(nestedValue);
          flattenedStrings.push(nested.strings[nestedIndex + 1] ?? "");
        });
        flattenedStrings[flattenedStrings.length - 1] +=
          strings[index + 1] ?? "";
      } else {
        flattenedValues.push(value);
        flattenedStrings.push(strings[index + 1] ?? "");
      }
    });

    return { strings: flattenedStrings, values: flattenedValues };
  };

  return {
    Prisma: {
      sql: buildSql,
      empty: { strings: [""], values: [] },
    },
  };
});

import {
  extractDisplayableMastraMessageParts,
  extractDisplayableMastraMessageText,
  getAdminTellerAgentConversationDetail,
  listAdminTellerAgentConversations,
  recordAdminTellerAgentConversationAccessAudit,
} from "./teller-agent-conversations";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
  },
}));

const queryMock = prisma.$queryRaw as jest.Mock;
const executeMock = prisma.$executeRaw as jest.Mock;

function sqlText(sql: unknown) {
  return (sql as { strings?: string[] }).strings?.join("?") ?? String(sql);
}

function sqlValues(sql: unknown) {
  return (sql as { values?: unknown[] }).values ?? [];
}

const validChartPayload = {
  type: "bar",
  title: "Gastos",
  valueFormat: "currency",
  defaultPeriodKey: "month",
  xAxisLabel: "Categoria",
  series: [{ key: "expenses", label: "Gastos" }],
  periods: [
    {
      key: "month",
      label: "Mês",
      data: [{ x: "Mercado", values: [{ key: "expenses", value: 120 }] }],
    },
  ],
};

describe("admin Teller Agent conversations helper", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("scopes list queries to current-format Teller Agent resources and excludes legacy threads", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations();

    const listSql = sqlText(queryMock.mock.calls[0][0]);
    expect(listSql).toContain(`JOIN "User" u ON t."resourceId" = ? || u.id`);
    expect(listSql).toContain(`t.id <> ? || u.id`);
    expect(listSql).toContain("LEFT JOIN LATERAL");
    expect(listSql).toContain("LIMIT ? OFFSET ?");
    expect(sqlValues(queryMock.mock.calls[0][0])).toEqual([
      "teller-agent-chat:",
      "teller-agent-chat:",
      "teller-agent-chat:",
      "teller-agent:",
      expect.any(Date),
      expect.any(Date),
      50,
      0,
    ]);
  });

  it("filters list queries by exact user ID when provided", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations({ userId: "user-1" });

    const listSql = sqlText(queryMock.mock.calls[0][0]);
    expect(listSql).toContain("u.id = ?");
    expect(listSql).toContain("LIMIT ? OFFSET ?");
    expect(sqlValues(queryMock.mock.calls[0][0])).toContain("user-1");
  });

  it("escapes wildcard characters in user search filters", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: 0n }]);

    await listAdminTellerAgentConversations({ search: "ana_%\\finance" });

    const listSql = sqlText(queryMock.mock.calls[0][0]);
    expect(listSql).toContain("u.name ILIKE ? ESCAPE '\\'");
    expect(listSql).toContain("u.email ILIKE ? ESCAPE '\\'");
    expect(sqlValues(queryMock.mock.calls[0][0])).toContain(
      "%ana\\_\\%\\\\finance%"
    );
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

  it("handles parser edge cases deterministically", () => {
    expect(
      extractDisplayableMastraMessageParts({
        parts: [
          [{ type: "text", text: "aninhado" }],
          { type: "text", text: "" },
          { type: "unknown", text: "ignorar" },
          "texto solto",
        ],
      })
    ).toEqual([
      { type: "text", text: "aninhado" },
      { type: "text", text: "texto solto" },
    ]);

    expect(extractDisplayableMastraMessageText("{json inválido")).toBe(
      "{json inválido"
    );
  });

  it("extracts tool invocation error mapping", () => {
    expect(
      extractDisplayableMastraMessageParts({
        parts: [
          {
            type: "tool-invocation",
            toolInvocation: {
              toolName: "get_user_data",
              toolCallId: "call-error",
              state: "error",
              input: { question: "saldo" },
              error: "falha",
            },
          },
        ],
      })
    ).toEqual([
      {
        type: "tool-get_user_data",
        state: "output-error",
        toolCallId: "call-error",
        input: { question: "saldo" },
        output: undefined,
        errorText: "falha",
      },
    ]);
  });

  it("extracts tool invocation string failure results as errors", () => {
    expect(
      extractDisplayableMastraMessageParts({
        parts: [
          {
            type: "tool-invocation",
            toolInvocation: {
              toolName: "get_user_data",
              toolCallId: "call-result-error",
              state: "result",
              args: { sql: "select" },
              result: "Nao consegui executar a consulta no banco agora.",
            },
          },
        ],
      })
    ).toEqual([
      {
        type: "tool-get_user_data",
        state: "output-error",
        toolCallId: "call-result-error",
        input: { sql: "select" },
        output: "Nao consegui executar a consulta no banco agora.",
        errorText: "Nao consegui executar a consulta no banco agora.",
      },
    ]);
  });

  it("extracts recoverable build_chart invocation errors with output-available state", () => {
    expect(
      extractDisplayableMastraMessageParts({
        parts: [
          {
            type: "tool-invocation",
            toolInvocation: {
              toolName: "build_chart",
              toolCallId: "call-chart",
              state: "result",
              args: validChartPayload,
              result: { error: true, message: "series: Required" },
            },
          },
        ],
      })
    ).toEqual([
      {
        type: "tool-build_chart",
        state: "output-available",
        toolCallId: "call-chart",
        input: validChartPayload,
        output: { error: true, message: "series: Required" },
        errorText: "series: Required",
      },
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

    const threadSql = sqlText(queryMock.mock.calls[0][0]);
    expect(threadSql).toContain(`JOIN "User" u ON t."resourceId" = ? || u.id`);
    expect(threadSql).toContain(`AND t."resourceId" = ? || u.id`);
    expect(threadSql).toContain(`AND t.id <> ? || u.id`);
    expect(sqlValues(queryMock.mock.calls[0][0])).toEqual([
      "teller-agent-chat:",
      "thread-1",
      "teller-agent-chat:",
      "teller-agent:",
    ]);

    const messagesSql = sqlText(queryMock.mock.calls[1][0]);
    expect(messagesSql).toContain(`"resourceId" = ? || ?`);
    expect(messagesSql).toContain("role IN ('user', 'assistant')");
    expect(messagesSql).toContain("LIMIT ?");
    expect(sqlValues(queryMock.mock.calls[1][0])).toEqual([
      "thread-1",
      "teller-agent-chat:",
      "user-1",
      51,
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
            input: {
              redacted: true,
              reason:
                "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
              summary: { type: "object", keys: ["query"] },
            },
            output: {
              redacted: true,
              reason:
                "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
              summary: { type: "object", keys: ["rows"] },
            },
            errorText: undefined,
          },
          { type: "text", text: "Olá" },
        ],
        createdAt: "2026-05-01T10:01:00.000Z",
      },
    ]);
  });

  it("returns cursor pagination metadata for detail responses", async () => {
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
          id: "m3",
          createdAt: new Date("2026-05-01T10:02:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "m-old-extra",
          role: "user",
          content: "extra",
          createdAt: new Date("2026-05-01T09:59:00.000Z"),
        },
        {
          id: "m1",
          role: "user",
          content: "Oi",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
        {
          id: "m2",
          role: "assistant",
          content: "Olá",
          createdAt: new Date("2026-05-01T10:01:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1", {
      beforeMessageId: "m3",
      limit: 2,
    });

    expect(result?.messages.map(message => message.id)).toEqual(["m1", "m2"]);
    expect(result?.pagination).toEqual({
      limit: 2,
      hasMore: true,
      nextBeforeMessageId: "m1",
    });
    expect(sqlText(queryMock.mock.calls[1][0])).toContain(
      'SELECT "createdAt", id'
    );
    expect(sqlValues(queryMock.mock.calls[1][0])).toContain("m3");
    expect(sqlText(queryMock.mock.calls[2][0])).toContain(
      'AND ("createdAt", id) < (?, ?)'
    );
  });

  it("falls back to the latest detail page when the message cursor is stale", async () => {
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
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: "m1",
          role: "user",
          content: "Oi",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1", {
      beforeMessageId: "stale-cursor",
      limit: 50,
    });

    expect(result?.messages.map(message => message.id)).toEqual(["m1"]);
    expect(sqlValues(queryMock.mock.calls[1][0])).toContain("stale-cursor");
    expect(sqlText(queryMock.mock.calls[2][0])).not.toContain(
      'AND ("createdAt", id) <'
    );
  });

  it("preserves completed chart outputs but redacts tool errors in admin detail", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: { accountId: "acc-1" },
                output: { title: "Gastos", series: [{ label: "Cartão" }] },
              },
              {
                type: "tool-get_user_data",
                state: "output-error",
                errorText: "Saldo da conta 123 falhou",
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts).toEqual([
      {
        type: "tool-build_chart",
        state: "output-available",
        toolCallId: undefined,
        input: {
          redacted: true,
          reason:
            "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
          summary: { type: "object", keys: ["accountId"] },
        },
        output: { title: "Gastos", series: [{ label: "Cartão" }] },
        errorText: undefined,
      },
      {
        type: "tool-get_user_data",
        state: "output-error",
        toolCallId: undefined,
        input: undefined,
        output: undefined,
        errorText: "Saldo da conta 123 falhou",
      },
    ]);
  });

  it("redacts successful get_user_data SQL inputs in admin detail", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: { sql: "SELECT * FROM transactions" },
                output: { rows: 1 },
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts[0]).toEqual({
      type: "tool-get_user_data",
      state: "output-available",
      toolCallId: undefined,
      input: {
        redacted: true,
        reason:
          "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
        summary: { type: "object", keys: ["sql"] },
      },
      output: {
        redacted: true,
        reason:
          "Payload ocultado na visão administrativa para evitar exposição de dados sensíveis.",
        summary: { type: "object", keys: ["rows"] },
      },
      errorText: undefined,
    });
  });

  it("preserves raw get_user_data error payloads in admin detail", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-get_user_data",
                state: "output-available",
                input: { sql: "SELECT * FROM missing WHERE userId = $1" },
                output: "Nao consegui executar a consulta no banco agora.",
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts[0]).toEqual({
      type: "tool-get_user_data",
      state: "output-error",
      toolCallId: undefined,
      input: { sql: "SELECT * FROM missing WHERE userId = $1" },
      output: "Nao consegui executar a consulta no banco agora.",
      errorText: "Nao consegui executar a consulta no banco agora.",
    });
  });

  it("preserves valid build_chart inputs for admin debugging", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: validChartPayload,
                output: validChartPayload,
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts[0]).toMatchObject({
      type: "tool-build_chart",
      input: validChartPayload,
      output: validChartPayload,
    });
  });

  it("preserves recoverable build_chart state when legacy error output has valid input", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                input: validChartPayload,
                output: { error: true, message: "periods: Required" },
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts[0]).toEqual({
      type: "tool-build_chart",
      state: "output-available",
      toolCallId: undefined,
      input: validChartPayload,
      output: { error: true, message: "periods: Required" },
      errorText: "periods: Required",
    });
  });

  it("normalizes semantic tool failure outputs and preserves raw error payloads", async () => {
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
          role: "assistant",
          content: {
            parts: [
              {
                type: "tool-build_chart",
                state: "output-available",
                output: { error: true, message: "periods: Required" },
              },
              {
                type: "tool-firecrawl_search",
                state: "output-available",
                output: {
                  ok: false,
                  failure: { message: "Não consegui consultar a web." },
                },
              },
            ],
          },
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
        },
      ]);

    const result = await getAdminTellerAgentConversationDetail("thread-1");

    expect(result?.messages[0].parts).toEqual([
      {
        type: "tool-build_chart",
        state: "output-error",
        toolCallId: undefined,
        input: undefined,
        output: { error: true, message: "periods: Required" },
        errorText: "periods: Required",
      },
      {
        type: "tool-firecrawl_search",
        state: "output-error",
        toolCallId: undefined,
        input: undefined,
        output: {
          ok: false,
          failure: { message: "Não consegui consultar a web." },
        },
        errorText: "Não consegui consultar a web.",
      },
    ]);
  });

  it("truncates long previews at the deterministic boundary", async () => {
    queryMock
      .mockResolvedValueOnce([
        {
          threadId: "thread-1",
          userId: "user-1",
          userName: "Ana",
          userEmail: "ana@example.com",
          title: "Conversa",
          createdAt: new Date("2026-05-01T10:00:00.000Z"),
          updatedAt: new Date("2026-05-01T10:01:00.000Z"),
          latestActivityAt: new Date("2026-05-01T10:02:00.000Z"),
          messageCount: 1n,
          userMessageCount: 1n,
          lastUserMessageContent: "x".repeat(181),
        },
      ])
      .mockResolvedValueOnce([{ total: 1n }]);

    const result = await listAdminTellerAgentConversations();

    expect(result.conversations[0].lastUserMessagePreview).toHaveLength(180);
    expect(result.conversations[0].lastUserMessagePreview).toBe(
      `${"x".repeat(177)}...`
    );
  });

  it("records immutable admin conversation access audits with parameterized SQL", async () => {
    executeMock.mockResolvedValueOnce(1);

    await recordAdminTellerAgentConversationAccessAudit({
      adminUserId: "admin-1",
      targetUserId: "user-1",
      threadId: "thread-1",
      beforeMessageId: "m1",
      messageLimit: 50,
      returnedMessageCount: 10,
      hasMore: true,
    });

    const auditSql = sqlText(executeMock.mock.calls[0][0]);
    expect(auditSql).toContain(
      "INSERT INTO admin_teller_agent_conversation_access_audits"
    );
    expect(sqlValues(executeMock.mock.calls[0][0])).toEqual([
      expect.any(String),
      "admin-1",
      "user-1",
      "thread-1",
      "m1",
      50,
      10,
      true,
      null,
      null,
      null,
    ]);
  });
});
