#!/usr/bin/env tsx

import "./load-env";
import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";
import { ConsentStatus } from "@prisma/client";

const usage = () => {
  console.error("❌ Usage: npm run revoke-especific-consent -- <consentId>");
  console.error("Example: npm run revoke-especific-consent -- some-consent-id");
};

async function main(): Promise<void> {
  const consentId = process.argv[2];
  const forceFlag = process.argv.includes("--force");

  if (!consentId) {
    usage();
    console.error("Tip: use --force to marcar como REJECTED mesmo se a API recusar.");
    process.exit(1);
  }

  const consent = await prisma.consent.findUnique({
    where: { consentId },
    include: { user: { select: { email: true, name: true } } },
  });

  if (!consent) {
    console.error(`❌ Consentimento não encontrado: ${consentId}`);
    process.exit(1);
  }

  const label = consent.organizationName || consent.clientId || consent.consentId;
  console.log(
    `🔄 Revogando consentimento ${label} (${consentId}) para o usuário ${
      consent.user?.email ?? "(sem email)"
    }`
  );

  const revokeCandidates = [
    { id: consent.consentId, source: "consentId" },
    consent.consentIdUrn && consent.consentIdUrn !== consent.consentId
      ? { id: consent.consentIdUrn, source: "consentIdUrn" }
      : null,
  ].filter(Boolean) as { id: string; source: string }[];

  let revokedWith: string | null = null;
  let lastError: unknown = null;

  for (const candidate of revokeCandidates) {
    try {
      console.log(`  📡 Tentando revogar usando ${candidate.source}: ${candidate.id}`);
      await revokeConsent(candidate.id);
      revokedWith = candidate.source;
      break;
    } catch (error) {
      lastError = error;
      console.error(
        `  ⚠️  Erro ao usar ${candidate.source}:`,
        error instanceof Error ? error.message : error
      );
    }
  }

  if (!revokedWith) {
    if (!forceFlag) {
      console.error("❌ Falha ao revogar consentimento via API:", lastError);
      console.error("ℹ️  Rode com --force para apenas marcar REJECTED localmente.");
      process.exit(1);
    }
    console.warn(
      "⚠️  Revogação na API falhou, mas --force foi fornecido. Atualizando status local mesmo assim."
    );
  }

  console.log(
    `✅ Requisição de revogação enviada à API do Open Finance (via ${revokedWith})`
  );

  try {
    await prisma.consent.update({
      where: { consentId },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
    console.log(`🗄️ Status atualizado para REJECTED no banco de dados`);
  } catch (error) {
    console.error("❌ Falha ao atualizar o status do consentimento:", error);
    process.exit(1);
  }
}

main().catch(error => {
  console.error("❌ Erro inesperado:", error);
  process.exit(1);
});
