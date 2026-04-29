import type {
  InsightCandidate,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import { hashNotificationRef } from "../observability";
import { createNotificationPayloadRenderer } from "./compose-notification-payloads";

jest.mock("./fetch-monthly-expense-baseline", () => ({
  fetchMonthlyExpenseBaseline: jest.fn().mockResolvedValue(null),
}));

import { fetchMonthlyExpenseBaseline } from "./fetch-monthly-expense-baseline";
const mockFetchBaseline = fetchMonthlyExpenseBaseline as jest.Mock;

function buildInput(
  overrides: Partial<NotificationRunInput> = {}
): NotificationRunInput {
  return {
    userId: "user-1",
    trigger: "manual",
    dryRun: false,
    maxNotifications: 1,
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
      label: "22-28 fev 2026",
    },
    idempotency: {
      runId: "run-1",
      idempotencyKey: "notif:user-1:weekly_digest:2026-W09",
      periodKey: "2026-W09",
    },
    ...overrides,
  };
}

function buildSnapshot(
  overrides: Partial<NotificationSnapshot> = {}
): NotificationSnapshot {
  return {
    userId: "user-1",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
    },
    generatedAt: "2026-03-01T01:00:00.000Z",
    schemaVersion: "1",
    income: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_income",
          label: "Receitas",
          unit: "currency_cents",
          value: 240000,
          previousValue: 210000,
          delta: 30000,
          deltaPercent: 0.143,
        },
      ],
    },
    expenses: {
      status: "available",
      summaryMetrics: [
        {
          key: "total_expenses",
          label: "Despesas",
          unit: "currency_cents",
          value: 180000,
          previousValue: 135000,
          delta: 45000,
          deltaPercent: 0.333,
        },
        {
          key: "net_cashflow",
          label: "Saldo líquido",
          unit: "currency_cents",
          value: 60000,
          previousValue: 75000,
          delta: -15000,
          deltaPercent: -0.2,
        },
      ],
      breakdowns: [
        {
          key: "largest_expense_category",
          label: "Maior categoria",
          items: [
            {
              key: "food",
              label: "Restaurantes e bares",
              amount: 75000,
              share: 0.417,
              rank: 1,
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

function buildCandidate(
  overrides: Partial<InsightCandidate> = {}
): InsightCandidate {
  return {
    id: "candidate-1",
    notificationKind: "weekly_digest",
    tags: ["weekly_digest", "cashflow", "calendar_week"],
    theme: "cashflow",
    period: {
      kind: "calendar_week",
      startAt: "2026-02-22T00:00:00-03:00",
      endAt: "2026-02-28T23:59:59-03:00",
      weekDefinition: "monday_to_sunday",
    },
    score: {
      relevance: 0.8,
      confidence: 0.9,
      priority: 0.7,
      total: 0.8,
    },
    priority: 70,
    confidence: 0.9,
    reasoningSummary:
      "Resumo semanal com foco no equilíbrio entre receitas e despesas no período.",
    evidence: [
      {
        sectionKey: "income",
        metricKey: "total_income",
        statement: "Income total for the week is 240000 cents.",
        comparisonBasis: "same_period",
      },
      {
        sectionKey: "expenses",
        metricKey: "total_expenses",
        statement: "Expense total for the week is 180000 cents.",
        comparisonBasis: "same_period",
      },
      {
        sectionKey: "expenses",
        metricKey: "net_cashflow",
        statement: "Net cashflow for the week is 60000 cents.",
        comparisonBasis: "income_minus_expenses",
      },
      {
        sectionKey: "expenses",
        breakdownKey: "largest_expense_category",
        breakdownItemKey: "food",
        statement:
          "Restaurantes e bares is the largest expense category in the week.",
        comparisonBasis: "expense_categories_top1",
      },
    ],
    eligible: true,
    contentBrief: {
      headlineAngle: "weekly_digest_cashflow_focus",
      keyFacts: [
        "income_cents=240000",
        "expenses_cents=180000",
        "net_cashflow_cents=60000",
      ],
      suggestedHighlights: [
        {
          id: "weekly_digest_primary",
          text: "Resumo semanal preparado com base em receitas, despesas e saldo líquido.",
        },
      ],
      ctaIntent: {
        label: "Ver detalhes",
        actionKey: "open_weekly_digest",
      },
    },
    ...overrides,
  };
}

function buildModelResponse(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    title: "Resumo semanal",
    summary:
      "Em 22-28 fev 2026, suas receitas foram R$ 2.400,00 e suas despesas ficaram em R$ 1.800,00.",
    highlights: [
      {
        id: "highlight-1",
        text: "Saldo da semana: R$ 600,00.",
      },
    ],
    cta: {
      label: "Abrir resumo",
      actionKey: "open_weekly_digest",
    },
    ...overrides,
  });
}

function buildTimeoutError(): Error {
  const error = new Error("Notification composer exceeded timeout");
  error.name = "NotificationComposerTimeoutError";
  return error;
}

function setupRenderer(
  options: {
    invokeModel?: jest.Mock;
    styleProfile?: "default" | "weekly_analysis_followup";
  } = {}
) {
  const invokeModel =
    options.invokeModel ??
    jest.fn(async () => {
      return buildModelResponse();
    });
  const captureException = jest.fn();
  const logger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  return {
    invokeModel,
    captureException,
    logger,
    renderer: createNotificationPayloadRenderer({
      invokeModel,
      captureException,
      logger,
      styleProfile: options.styleProfile,
    }),
  };
}

describe("createNotificationPayloadRenderer", () => {
  it("returns a canonical NotificationPayload in pt-BR for valid AI output", async () => {
    const setup = setupRenderer();

    const payloads = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      id: "payload:candidate-1",
      notificationKind: "weekly_digest",
      content: {
        title: "Resumo semanal",
        locale: "pt-BR",
        cta: {
          label: "Ver detalhes",
          actionKey: "open_weekly_digest",
        },
      },
      metadata: {
        priority: 70,
        candidateId: "candidate-1",
        dedupeKey: "notif:user-1:weekly_digest:2026-W09",
        idempotencyKey: "notif:user-1:weekly_digest:2026-W09",
        tags: ["weekly_digest", "cashflow", "calendar_week"],
      },
    });
    expect(setup.captureException).not.toHaveBeenCalled();
  });

  it("falls back when the AI returns an empty response", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => "   "),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.title).toBe("Resumo da sua semana");
    expect(payload.content.summary).toContain("R$ 2.400,00");
    expect(payload.content.summary).toContain("R$ 1.800,00");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "empty_response",
          runRef: hashNotificationRef("run-1"),
          idempotencyRef: hashNotificationRef(
            "notif:user-1:weekly_digest:2026-W09"
          ),
        }),
      })
    );
    const fallbackExtra = setup.captureException.mock.calls[0]?.[1]?.extra as
      | Record<string, unknown>
      | undefined;
    expect(fallbackExtra).toBeDefined();
    expect(fallbackExtra).not.toHaveProperty("runId");
    expect(fallbackExtra).not.toHaveProperty("idempotencyKey");
  });

  it("falls back when the AI returns invalid JSON", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => "{not-json"),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.title).toBe("Resumo da sua semana");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "invalid_json",
        }),
      })
    );
  });

  it("falls back when the AI returns schema-invalid JSON", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () =>
        JSON.stringify({
          title: "Resumo semanal",
          highlights: [{ text: "Saldo da semana: R$ 600,00." }],
        })
      ),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.title).toBe("Resumo da sua semana");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "schema_invalid",
        }),
      })
    );
  });

  it("falls back when the AI provider times out", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => {
        throw buildTimeoutError();
      }),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.title).toBe("Resumo da sua semana");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "timeout",
        }),
      })
    );
  });

  it("falls back when the AI provider fails", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => {
        throw new Error("Provider failure");
      }),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.title).toBe("Resumo da sua semana");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "provider_error",
        }),
      })
    );
  });

  it("falls back when AI introduces a numeric value not present in the composer facts", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () =>
        buildModelResponse({
          summary:
            "Em 22-28 fev 2026, suas receitas foram R$ 2.400,00 e suas despesas ficaram em R$ 999,00.",
        })
      ),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.summary).not.toContain("R$ 999,00");
    expect(payload.content.summary).toContain("R$ 1.800,00");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "numeric_guard",
        }),
      })
    );
  });

  it("falls back when the AI introduces an unsupported channel instruction", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () =>
        buildModelResponse({
          summary:
            "Em 22-28 fev 2026, toque para abrir WhatsApp e ver seu resumo.",
        })
      ),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.summary.toLowerCase()).not.toContain("whatsapp");
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "unsafe_channel_instruction",
        }),
      })
    );
  });

  it("falls back when the AI introduces an unauthorized CTA action", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () =>
        buildModelResponse({
          cta: {
            label: "Abrir resumo",
            actionKey: "open_whatsapp",
          },
        })
      ),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    expect(payload.content.cta).toEqual({
      label: "Ver detalhes",
      actionKey: "open_weekly_digest",
    });
    expect(setup.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          fallbackReason: "invalid_cta_action",
        }),
      })
    );
  });

  it("preserves the same input numbers in deterministic fallback output", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => ""),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    const text = [
      payload.content.summary,
      ...payload.content.highlights.map(highlight => highlight.text),
    ].join(" ");

    expect(text).toContain("R$ 2.400,00");
    expect(text).toContain("R$ 1.800,00");
    expect(text).toContain("R$ 600,00");
    expect(text).not.toContain("R$ 999,00");
  });

  it("returns byte-stable fallback output for fixed inputs", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => "{not-json"),
    });
    const params = {
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    };

    const first = await setup.renderer.renderPayloads(params);
    const second = await setup.renderer.renderPayloads(params);

    expect(second).toEqual(first);
  });

  it("uses deterministic pt-BR fallback copy when metrics and suggested highlights are absent", async () => {
    const setup = setupRenderer({
      invokeModel: jest.fn(async () => "{not-json"),
    });

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot({
        income: {
          status: "available",
          summaryMetrics: [],
        },
        expenses: {
          status: "available",
          summaryMetrics: [],
          breakdowns: [],
        },
      }),
      selectedCandidates: [
        buildCandidate({
          reasoningSummary:
            "Weekly digest highlights the overall cashflow balance from weekly aggregates.",
          contentBrief: {
            headlineAngle: "weekly_digest_cashflow_focus",
            keyFacts: [],
            suggestedHighlights: [],
          },
        }),
      ],
    });

    expect(payload.content.summary).toContain(
      "consolidamos o resumo semanal com base no seu fluxo de caixa"
    );
    expect(payload.content.summary).not.toContain("Weekly digest");
    expect(payload.content.highlights[0]).toEqual({
      id: "weekly_digest_default",
      text: "Destaque da semana: equilíbrio entre receitas e despesas.",
    });
  });

  it("skips ineligible selected candidates without producing payloads", async () => {
    const setup = setupRenderer();

    const payloads = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [
        buildCandidate({
          id: "candidate-ineligible",
          eligible: false,
          suppressionReasons: ["insufficient_signal"],
        }),
      ],
    });

    expect(payloads).toEqual([]);
    expect(setup.invokeModel).not.toHaveBeenCalled();
  });

  it("preserves selected candidate order in the returned array", async () => {
    const invokeModel = jest
      .fn()
      .mockResolvedValueOnce(
        buildModelResponse({
          title: "Primeiro resumo",
        })
      )
      .mockResolvedValueOnce(
        buildModelResponse({
          title: "Segundo resumo",
        })
      );
    const setup = setupRenderer({ invokeModel });

    const payloads = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [
        buildCandidate({ id: "candidate-1" }),
        buildCandidate({
          id: "candidate-2",
          priority: 60,
          theme: "expenses",
          tags: ["weekly_digest", "expenses", "calendar_week"],
          contentBrief: {
            headlineAngle: "weekly_digest_expenses_focus",
            keyFacts: [
              "income_cents=240000",
              "expenses_cents=180000",
              "net_cashflow_cents=60000",
            ],
            suggestedHighlights: [
              {
                id: "weekly_digest_primary",
                text: "Resumo semanal focado em despesas e saldo líquido.",
              },
            ],
            ctaIntent: {
              label: "Ver detalhes",
              actionKey: "open_weekly_digest",
            },
          },
        }),
      ],
    });

    expect(payloads).toHaveLength(2);
    expect(payloads[0]?.metadata.candidateId).toBe("candidate-1");
    expect(payloads[0]?.content.title).toBe("Primeiro resumo");
    expect(payloads[1]?.metadata.candidateId).toBe("candidate-2");
    expect(payloads[1]?.content.title).toBe("Segundo resumo");
  });

  it("returns a payload shape that stays channel-agnostic for downstream adapters", async () => {
    const setup = setupRenderer();

    const [payload] = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    const allContentText = [
      payload.content.title,
      payload.content.summary,
      ...payload.content.highlights.map(highlight => highlight.text),
      payload.content.cta?.label ?? "",
    ].join(" ");

    expect(allContentText.toLowerCase()).not.toContain("whatsapp");
    expect(Object.keys(payload.metadata).sort()).toEqual([
      "candidateId",
      "dedupeKey",
      "idempotencyKey",
      "priority",
      "tags",
    ]);
    expect(payload).not.toHaveProperty("providerMessageId");
  });

  it("uses weekly analysis follow-up style instructions when requested", async () => {
    const setup = setupRenderer({
      styleProfile: "weekly_analysis_followup",
    });

    await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    const firstCall = setup.invokeModel.mock.calls[0]?.[0] as
      | { prompt?: string }
      | undefined;
    expect(firstCall?.prompt).toContain("CASO IDENTIFICADO:");
    expect(firstCall?.prompt).toContain("FORMATO DE SAIDA (JSON):");
    expect(firstCall?.prompt).toContain("TOM OBRIGATORIO:");
  });

  it("continues with cold-start classifier when baseline fetch throws", async () => {
    mockFetchBaseline.mockRejectedValueOnce(new Error("DB connection refused"));

    const setup = setupRenderer({
      styleProfile: "weekly_analysis_followup",
    });

    const payloads = await setup.renderer.renderPayloads({
      input: buildInput(),
      snapshot: buildSnapshot(),
      selectedCandidates: [buildCandidate()],
    });

    // Pipeline must not throw and must produce a payload
    expect(payloads).toHaveLength(1);

    // Prompt should still use the weekly analysis path (cold-start case)
    const firstCall = setup.invokeModel.mock.calls[0]?.[0] as
      | { prompt?: string }
      | undefined;
    expect(firstCall?.prompt).toContain("CASO IDENTIFICADO:");

    // Failure must be logged as a warning (not silently swallowed)
    expect(setup.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("baseline"),
      expect.objectContaining({ userId: "user-1" })
    );
  });
});
