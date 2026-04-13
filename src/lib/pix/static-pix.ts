import { randomUUID } from "crypto";
import { isValidCpf } from "@/lib/validations/cpf";

const DEFAULT_MERCHANT_CITY = "SAO PAULO";
const MERCHANT_NAME_MAX_LENGTH = 25;
const MERCHANT_CITY_MAX_LENGTH = 15;

export type PixKeyType = "cpf" | "email";

type StaticPixGenerationErrorCode =
  | "INVALID_MERCHANT_NAME"
  | "INVALID_PIX_KEY"
  | "PIX_CODE_GENERATION_FAILED";

export class StaticPixGenerationError extends Error {
  readonly code: StaticPixGenerationErrorCode;

  constructor(code: StaticPixGenerationErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type GenerateStaticPixCodeInput = {
  pixKey: string;
  keyType: PixKeyType;
  amountCents: number;
  merchantName: string | null | undefined;
  merchantCity?: string | null;
  infoAdditional?: string;
  txid?: string;
};

export type GenerateStaticPixCodeOutput = {
  copyPasteCode: string;
  txid: string;
};

type PixUtilsModule = {
  createStaticPix: (params: {
    merchantName: string;
    merchantCity: string;
    pixKey: string;
    infoAdicional: string;
    txid: string;
    transactionAmount: number;
  }) => {
    message?: string;
    toBRCode: () => string;
  };
  hasError: (value: unknown) => value is { message: string };
};

let cachedPixUtils: PixUtilsModule | null = null;

function getPixUtils(): PixUtilsModule {
  if (cachedPixUtils) {
    return cachedPixUtils;
  }

  // Prefer CommonJS resolution here to avoid unstable module-field bundles in
  // Next.js dev/runtime for pix generation.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  cachedPixUtils = require("pix-utils") as PixUtilsModule;
  return cachedPixUtils;
}

function normalizeText(value: string, maxLength: number): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function normalizePixKey(value: string, keyType: PixKeyType): string {
  if (keyType === "cpf") {
    return value.replace(/\D/g, "");
  }

  return value.trim().toLowerCase();
}

function resolveMerchantName(name: string | null | undefined): string {
  const normalized = normalizeText(name ?? "", MERCHANT_NAME_MAX_LENGTH);
  if (!normalized) {
    throw new StaticPixGenerationError(
      "INVALID_MERCHANT_NAME",
      "Recipient merchant name is missing or invalid"
    );
  }

  return normalized;
}

function resolveMerchantCity(city: string | null | undefined): string {
  const normalized = normalizeText(city ?? "", MERCHANT_CITY_MAX_LENGTH);
  if (normalized) {
    return normalized;
  }

  return DEFAULT_MERCHANT_CITY;
}

function ensureValidPixKey(pixKey: string, keyType: PixKeyType): string {
  const normalized = normalizePixKey(pixKey, keyType);
  if (!normalized) {
    throw new StaticPixGenerationError(
      "INVALID_PIX_KEY",
      "Pix key is missing or invalid"
    );
  }

  if (keyType === "cpf" && normalized.length !== 11) {
    throw new StaticPixGenerationError(
      "INVALID_PIX_KEY",
      "CPF Pix key must have 11 digits"
    );
  }

  if (keyType === "cpf" && !isValidCpf(normalized)) {
    throw new StaticPixGenerationError(
      "INVALID_PIX_KEY",
      "CPF Pix key is invalid"
    );
  }

  if (keyType === "email" && !normalized.includes("@")) {
    throw new StaticPixGenerationError(
      "INVALID_PIX_KEY",
      "Email Pix key is invalid"
    );
  }

  return normalized;
}

export function generateStaticPixCode(
  params: GenerateStaticPixCodeInput
): GenerateStaticPixCodeOutput {
  const { createStaticPix, hasError } = getPixUtils();
  const merchantName = resolveMerchantName(params.merchantName);
  const merchantCity = resolveMerchantCity(params.merchantCity);
  const pixKey = ensureValidPixKey(params.pixKey, params.keyType);
  const txid = params.txid ?? randomUUID().replace(/-/g, "").slice(0, 25);

  const transactionAmount = Number((params.amountCents / 100).toFixed(2));

  const pix = createStaticPix({
    merchantName,
    merchantCity,
    pixKey,
    infoAdicional: params.infoAdditional ?? "Pago com Teller",
    txid,
    transactionAmount,
  });

  if (hasError(pix)) {
    throw new StaticPixGenerationError(
      "PIX_CODE_GENERATION_FAILED",
      pix.message
    );
  }

  return {
    copyPasteCode: pix.toBRCode(),
    txid,
  };
}
