import { PrismaClient } from "@prisma/client";

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }

  return parsed;
}

const prismaClientSingleton = () => {
  const maxWait = parsePositiveInt(process.env.PRISMA_TRANSACTION_MAX_WAIT_MS);
  const timeout = parsePositiveInt(process.env.PRISMA_TRANSACTION_TIMEOUT_MS);

  return new PrismaClient({
    ...(maxWait || timeout
      ? {
          transactionOptions: {
            ...(maxWait ? { maxWait } : {}),
            ...(timeout ? { timeout } : {}),
          },
        }
      : {}),
  });
};

type GlobalThisWithPrisma = typeof globalThis & {
  prisma: ReturnType<typeof prismaClientSingleton> | undefined;
};

declare global {
  // eslint-disable-next-line no-var
  var prisma: undefined | ReturnType<typeof prismaClientSingleton>;
}

const prisma =
  (globalThis as GlobalThisWithPrisma).prisma ?? prismaClientSingleton();

if (process.env.NODE_ENV !== "production") {
  (globalThis as GlobalThisWithPrisma).prisma = prisma;
}

export { prisma };
