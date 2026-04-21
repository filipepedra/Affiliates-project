#!/usr/bin/env tsx

import "../load-env";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type CheckResult = {
  name: string;
  ok: boolean;
  details: string;
  prismaCode?: string;
};

function getPrismaCode(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code;
  }

  return undefined;
}

function getErrorSummary(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim().slice(0, 200) || error.name;
  }

  if (typeof error === "string") {
    return error.trim().slice(0, 200);
  }

  return "Unknown schema health failure";
}

async function runCheck(
  name: string,
  check: () => Promise<void>
): Promise<CheckResult> {
  try {
    await check();
    return {
      name,
      ok: true,
      details: "ok",
    };
  } catch (error) {
    const prismaCode = getPrismaCode(error);

    return {
      name,
      ok: false,
      details: getErrorSummary(error),
      ...(prismaCode ? { prismaCode } : {}),
    };
  }
}

async function main(): Promise<void> {
  const checks: CheckResult[] = [];

  checks.push(
    await runCheck("notification_preference_table_readable", async () => {
      await prisma.$queryRawUnsafe(
        'SELECT 1 FROM "NotificationPreference" LIMIT 1'
      );
    })
  );

  checks.push(
    await runCheck(
      "notification_preference_required_fields_readable",
      async () => {
        await prisma.$queryRawUnsafe(
          'SELECT "id", "userId", "notificationKind", "enabled" FROM "NotificationPreference" LIMIT 1'
        );
      }
    )
  );

  checks.push(
    await runCheck(
      "user_to_notification_preferences_relation_readable",
      async () => {
        await prisma.$queryRawUnsafe(
          'SELECT u."id", u."whatsappOptIn", np."notificationKind", np."enabled" FROM "User" u LEFT JOIN "NotificationPreference" np ON np."userId" = u."id" LIMIT 1'
        );
      }
    )
  );

  const ok = checks.every(check => check.ok);

  console.log(
    JSON.stringify(
      {
        ok,
        checkedAt: new Date().toISOString(),
        checks,
      },
      null,
      2
    )
  );

  await prisma.$disconnect();
  process.exit(ok ? 0 : 1);
}

main().catch(async error => {
  console.error("notification_settings_schema_health_check_failed", {
    details: getErrorSummary(error),
    prismaCode: getPrismaCode(error),
  });
  await prisma.$disconnect();
  process.exit(1);
});
