jest.mock("@mastra/core/tools", () => ({
  isValidationError: (output: unknown) =>
    Boolean(
      output &&
      typeof output === "object" &&
      (output as { validationError?: unknown }).validationError === true
    ),
}));

import {
  MastraToolValidationError,
  throwOnMastraToolValidationError,
} from "./tool-validation-error";

describe("throwOnMastraToolValidationError", () => {
  it("leaves tools without execute unchanged", () => {
    const tool = { id: "without-execute", execute: undefined };

    expect(throwOnMastraToolValidationError(tool, "Falha")).toBe(tool);
  });

  it("passes through non-validation outputs unchanged", async () => {
    const output = { ok: true };
    const tool = throwOnMastraToolValidationError(
      {
        execute: jest.fn().mockResolvedValue(output),
      },
      "Falha"
    );

    await expect(tool.execute?.()).resolves.toBe(output);
  });

  it("throws validation envelopes with a sanitized cause", async () => {
    const tool = throwOnMastraToolValidationError(
      {
        execute: jest.fn().mockResolvedValue({
          validationError: true,
          code: "invalid_type",
          message: "Invalid input",
          inputData: { sql: "select * from sensitive_table" },
          issues: [{ path: ["sql"], message: "Required" }],
        }),
      },
      "Não consegui executar a ferramenta."
    );

    await expect(tool.execute?.()).rejects.toMatchObject({
      name: "MastraToolValidationError",
      message: "Não consegui executar a ferramenta.",
      cause: {
        code: "invalid_type",
      },
    });

    await expect(tool.execute?.()).rejects.toBeInstanceOf(
      MastraToolValidationError
    );
  });

  it("does not copy validation messages into the error cause", async () => {
    const tool = throwOnMastraToolValidationError(
      {
        execute: jest.fn().mockResolvedValue({
          validationError: true,
          code: "invalid_type",
          message:
            "Validation failed. Provided arguments: {\"sql\":\"select * from sensitive_table\"}",
        }),
      },
      "Não consegui executar a ferramenta."
    );

    await expect(tool.execute?.()).rejects.toMatchObject({
      cause: {
        code: "invalid_type",
      },
    });
    await expect(tool.execute?.()).rejects.not.toMatchObject({
      cause: {
        message: expect.any(String),
      },
    });
  });
});
