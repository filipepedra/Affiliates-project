import {
  generateStaticPixCode,
  StaticPixGenerationError,
} from "@/lib/pix/static-pix";
import { createStaticPix, hasError } from "pix-utils";

jest.mock("pix-utils", () => ({
  createStaticPix: jest.fn(),
  hasError: jest.fn(),
}));

const mockedCreateStaticPix = createStaticPix as jest.MockedFunction<
  typeof createStaticPix
>;
const mockedHasError = hasError as jest.MockedFunction<typeof hasError>;

function expectGenerationError(
  fn: () => unknown,
  expectedCode: StaticPixGenerationError["code"]
) {
  try {
    fn();
    throw new Error("Expected generateStaticPixCode to throw");
  } catch (error) {
    expect(error).toBeInstanceOf(StaticPixGenerationError);
    expect((error as StaticPixGenerationError).code).toBe(expectedCode);
  }
}

describe("generateStaticPixCode", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedHasError.mockReturnValue(false);
    mockedCreateStaticPix.mockReturnValue({
      message: "",
      toBRCode: () => "000201TEST",
    } as unknown as ReturnType<typeof createStaticPix>);
  });

  it("throws INVALID_PIX_KEY for empty key", () => {
    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "email",
          pixKey: "",
          merchantName: "Tester",
        }),
      "INVALID_PIX_KEY"
    );
  });

  it("throws INVALID_PIX_KEY for cpf with wrong length", () => {
    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "cpf",
          pixKey: "1234567890",
          merchantName: "Tester",
        }),
      "INVALID_PIX_KEY"
    );
  });

  it("throws INVALID_PIX_KEY for cpf failing checksum", () => {
    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "cpf",
          pixKey: "12345678901",
          merchantName: "Tester",
        }),
      "INVALID_PIX_KEY"
    );
  });

  it("throws INVALID_PIX_KEY for email without at sign", () => {
    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "email",
          pixKey: "invalid-email",
          merchantName: "Tester",
        }),
      "INVALID_PIX_KEY"
    );
  });

  it("throws INVALID_MERCHANT_NAME for empty normalized merchant name", () => {
    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "email",
          pixKey: "valid@example.com",
          merchantName: "   ",
        }),
      "INVALID_MERCHANT_NAME"
    );
  });

  it("falls back merchant city to SAO PAULO when empty", () => {
    generateStaticPixCode({
      amountCents: 100,
      keyType: "email",
      pixKey: "valid@example.com",
      merchantName: "Tester",
      merchantCity: "",
      txid: "abc123",
    });

    expect(mockedCreateStaticPix).toHaveBeenCalledWith(
      expect.objectContaining({
        merchantCity: "SAO PAULO",
      })
    );
  });

  it("throws PIX_CODE_GENERATION_FAILED when pix-utils returns an error", () => {
    mockedHasError.mockReturnValue(true);
    mockedCreateStaticPix.mockReturnValue({
      message: "pix-utils error",
      toBRCode: () => "ignored",
    } as unknown as ReturnType<typeof createStaticPix>);

    expectGenerationError(
      () =>
        generateStaticPixCode({
          amountCents: 100,
          keyType: "email",
          pixKey: "valid@example.com",
          merchantName: "Tester",
          txid: "abc123",
        }),
      "PIX_CODE_GENERATION_FAILED"
    );
  });

  it("returns BR code and txid on success", () => {
    const result = generateStaticPixCode({
      amountCents: 12345,
      keyType: "email",
      pixKey: "valid@example.com",
      merchantName: "Tester",
      txid: "custom-txid",
    });

    expect(result).toEqual({
      copyPasteCode: "000201TEST",
      txid: "custom-txid",
    });
  });
});
