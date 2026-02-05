/** @jest-environment node */
import {
  creditCardDebitClassifierApple,
  creditCardDebitClassifierGeneric,
  creditCardDebitClassifierIfood,
  creditCardDebitIdentifier,
  STRICT_JSON_FORMAT_RULES,
} from "./credit-card-transaction-categorization";
import { callLLM } from "./llm-caller";
import * as Sentry from "@sentry/nextjs";

jest.mock("./llm-caller", () => ({
  callLLM: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const mockCallLLM = callLLM as jest.Mock;
const mockCaptureException = Sentry.captureException as jest.Mock;

describe("creditCardDebitIdentifier", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("returns parsed JSON and includes strict rules in prompt", async () => {
    mockCallLLM.mockResolvedValue(
      JSON.stringify({
        knowledge_level: "known",
        reason_name: "brand known",
        reason_mcc: "mcc aligns",
        reason_time: "time ok",
        reason_amount: "amount ok",
        mcc_status: "presente",
        mcc_fit: "alinhado",
        summary: "merchant known, aligns with mcc",
        decision_kind: "restaurante",
        decision_basis: "nome",
      })
    );

    const result = await creditCardDebitIdentifier(
      "Starbucks",
      42.5,
      "2024-10-01T10:00:00Z",
      5812,
      "DEBITO"
    );

    expect(result).toMatchObject({
      knowledge_level: "known",
      decision_kind: "restaurante",
    });

    const prompt = mockCallLLM.mock.calls[0][0] as string;
    expect(prompt).toContain(STRICT_JSON_FORMAT_RULES);
  });

  test("captures diagnostics when JSON parsing fails", async () => {
    const badResponse =
      "```json\n{“knowledge_level”: “known”, “summary”: “bad quotes”}\n```";
    mockCallLLM.mockResolvedValue(badResponse);

    await expect(
      creditCardDebitIdentifier(
        "Test Merchant",
        10,
        "2024-10-01T10:00:00Z",
        1234,
        "DEBITO"
      )
    ).rejects.toThrow("CreditCardDebitIdentifier parse failed");

    const extrasCall = mockCaptureException.mock.calls.find(
      call => call[1]?.extras
    );
    expect(extrasCall).toBeDefined();
    const extras = extrasCall?.[1]?.extras as {
      responseLength: number;
      responsePreview: string;
      hasMarkdownCodeFence: boolean;
      hasCurlyQuotes: boolean;
    };

    expect(extras).toEqual(
      expect.objectContaining({
        responseLength: badResponse.length,
        hasMarkdownCodeFence: true,
        hasCurlyQuotes: true,
      })
    );
    expect(typeof extras.responsePreview).toBe("string");
  });

  test("rejects JSON responses with JavaScript comments", async () => {
    const badResponse = '{"knowledge_level": "known" /* comment */}';
    mockCallLLM.mockResolvedValue(badResponse);

    await expect(
      creditCardDebitIdentifier(
        "Test Merchant",
        10,
        "2024-10-01T10:00:00Z",
        1234,
        "DEBITO"
      )
    ).rejects.toThrow("CreditCardDebitIdentifier parse failed");
  });
});

describe("classifier prompts", () => {
  test("include strict JSON format rules", () => {
    const generic = creditCardDebitClassifierGeneric("summary");
    const ifood = creditCardDebitClassifierIfood("summary");
    const apple = creditCardDebitClassifierApple("summary");

    for (const prompt of [generic, ifood, apple]) {
      expect(prompt).toContain(STRICT_JSON_FORMAT_RULES);
    }
  });
});
