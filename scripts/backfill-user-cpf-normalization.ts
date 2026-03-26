import "./load-env";

import { prisma } from "@/lib/prisma";
import { isValidCpf, normalizeCpf } from "@/lib/validations/cpf";

type BackfillStats = {
  scanned: number;
  alreadyNormalized: number;
  normalized: number;
  skippedInvalid: number;
  failed: number;
};

function shouldApplyChanges(args: string[]) {
  return args.includes("--apply");
}

async function main() {
  const args = process.argv.slice(2);
  const applyChanges = shouldApplyChanges(args);

  const stats: BackfillStats = {
    scanned: 0,
    alreadyNormalized: 0,
    normalized: 0,
    skippedInvalid: 0,
    failed: 0,
  };

  const users = await prisma.user.findMany({
    select: {
      id: true,
      cpf: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  console.log("Starting CPF normalization backfill", {
    mode: applyChanges ? "apply" : "dry-run",
    users: users.length,
  });

  for (const user of users) {
    stats.scanned += 1;
    const normalizedCpf = normalizeCpf(user.cpf);

    if (normalizedCpf === user.cpf && normalizedCpf.length === 11) {
      stats.alreadyNormalized += 1;
      continue;
    }

    if (!isValidCpf(normalizedCpf)) {
      stats.skippedInvalid += 1;
      console.warn("[cpf-backfill] skipped invalid CPF", { userId: user.id });
      continue;
    }

    if (!applyChanges) {
      stats.normalized += 1;
      console.log("[cpf-backfill] would normalize", { userId: user.id });
      continue;
    }

    try {
      await prisma.user.update({
        where: { id: user.id },
        data: { cpf: normalizedCpf },
      });
      stats.normalized += 1;
    } catch (error) {
      stats.failed += 1;
      console.error("[cpf-backfill] failed to normalize CPF", {
        userId: user.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  console.log("CPF normalization backfill finished", stats);
}

main()
  .catch(error => {
    console.error("CPF normalization backfill crashed", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
