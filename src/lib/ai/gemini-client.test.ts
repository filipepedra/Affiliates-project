/** @jest-environment node */

const mockGenerateContent = jest.fn();

jest.mock("@google/genai", () => {
  class MockApiError extends Error {
    status: number;

    constructor(status: number) {
      super(`status ${status}`);
      this.status = status;
    }
  }

  class MockGenerateContentResponse {}

  class MockGoogleGenAI {
    models = {
      generateContent: (...args: unknown[]) => mockGenerateContent(...args),
    };
  }

  return {
    ApiError: MockApiError,
    GenerateContentResponse: MockGenerateContentResponse,
    GoogleGenAI: MockGoogleGenAI,
  };
});

describe("gemini-client extraction paths", () => {
  const originalApiKey = process.env.GOOGLE_API_KEY;
  const originalApiVersion = process.env.GOOGLE_GENAI_API_VERSION;

  beforeEach(() => {
    jest.resetModules();
    mockGenerateContent.mockReset();
    process.env.GOOGLE_API_KEY = "test-api-key";
    process.env.GOOGLE_GENAI_API_VERSION = "v1beta";
  });

  afterAll(() => {
    if (originalApiKey === undefined) {
      delete process.env.GOOGLE_API_KEY;
    } else {
      process.env.GOOGLE_API_KEY = originalApiKey;
    }
    if (originalApiVersion === undefined) {
      delete process.env.GOOGLE_GENAI_API_VERSION;
    } else {
      process.env.GOOGLE_GENAI_API_VERSION = originalApiVersion;
    }
  });

  it("extracts text from root candidates content parts", async () => {
    mockGenerateContent.mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ text: '{"ok":true}' }],
          },
        },
      ],
    });

    const { generateGeminiText } = await import("./gemini-client");
    const result = await generateGeminiText("prompt");

    expect(result).toBe('{"ok":true}');
  });

  it("extracts text from nested response candidates content parts", async () => {
    mockGenerateContent.mockResolvedValue({
      response: {
        candidates: [
          {
            content: {
              parts: [{ text: '{"source":"nested"}' }],
            },
          },
        ],
      },
    });

    const { generateGeminiText } = await import("./gemini-client");
    const result = await generateGeminiText("prompt");

    expect(result).toBe('{"source":"nested"}');
  });

  it("throws null-with-diagnostics error when no text is found", async () => {
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ text: "   " }] } }],
    });

    const { generateGeminiText } = await import("./gemini-client");
    try {
      await generateGeminiText("prompt");
      throw new Error("expected generateGeminiText to throw");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toMatch(/Gemini API retornou resposta vazia ou inválida/);
      expect(message).toMatch(/paths=root\.text>root\.candidates/);
    }
  });
});
