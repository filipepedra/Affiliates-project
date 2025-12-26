#!/usr/bin/env tsx

import "./load-env";
import { prisma } from "@/lib/prisma";
import { revokeConsent } from "@/open-finance/api";
import { ConsentStatus } from "@prisma/client";
import { requireConfirmation } from "./utils/confirm-action";

const usage = () => {
  console.error("❌ Usage: npm run revoke-specific-consent -- <consentId> [--dry-run] [--yes]");
  console.error("Example: npm run revoke-specific-consent -- some-consent-id");
};

async function main(): Promise<void> {
  const consentId = process.argv[2];
  const forceFlag = process.argv.includes("--force");
  const dryRun = process.argv.includes("--dry-run");
  const assumeYes = process.argv.includes("--yes");

  if (!consentId) {
    usage();
    console.error(
      "Tip: use --force to mark as REJECTED even if the API refuses."
    );
    process.exit(1);
  }

  const consent = await prisma.consent.findUnique({
    where: { consentId },
    include: { user: { select: { email: true, name: true } } },
  });

  if (!consent) {
    console.error(`❌ Consent not found: ${consentId}`);
    process.exit(1);
  }

  await requireConfirmation(
    `Confirm revocation of consent ${consent.consentId} for ${
      consent.user?.email ?? "(no email)"
    }?`,
    { assumeYes }
  );

  if (dryRun) {
    const candidates = [
      { id: consent.consentId, source: "consentId" },
      consent.consentIdUrn && consent.consentIdUrn !== consent.consentId
        ? { id: consent.consentIdUrn, source: "consentIdUrn" }
        : null,
    ]
      .filter(Boolean)
      .map(candidate => `${candidate?.source}:${candidate?.id}`)
      .join(", ");

    console.log("[dry-run] The script ran in simulation mode.");
    console.log(
      `  ℹ️  Consent ${consent.consentId} (${consent.user?.email ?? "no email"}) would be revoked via: ${candidates}`
    );
    process.exit(0);
  }

  const label = consent.organizationName || consent.clientId || consent.consentId;
  console.log(
    `🔄 Revoking consent ${label} (${consentId}) for user ${
      consent.user?.email ?? "(no email)"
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
      console.log(
        `  📡 Attempting to revoke using ${candidate.source}: ${candidate.id}`
      );
      await revokeConsent(candidate.id);
      revokedWith = candidate.source;
      break;
    } catch (error) {
      lastError = error;
      console.error(
        `  ⚠️  Error using ${candidate.source}:`,
        error instanceof Error ? error.message : error
      );
    }
  }

  if (!revokedWith) {
    if (!forceFlag) {
      console.error("❌ Failed to revoke consent via API:", lastError);
      console.error(
        "ℹ️  Run with --force to only mark REJECTED locally."
      );
      process.exit(1);
    }
    console.warn(
      "⚠️  API revocation failed, but --force was provided. Updating local status anyway."
    );
  }

  console.log(
    `✅ Revocation request sent to Open Finance API (via ${revokedWith})`
  );

  try {
    await prisma.consent.update({
      where: { consentId },
      data: {
        status: ConsentStatus.REJECTED,
        statusUpdateDateTime: new Date(),
      },
    });
    console.log("🗄️ Status updated to REJECTED in the database");
    console.log(
      `📝 Audit: consent ${consentId} marked REJECTED (revokedWith=${revokedWith ?? "none"})`
    );
  } catch (error) {
    console.error("❌ Failed to update consent status:", error);
    process.exit(1);
  }
}

main().catch(error => {
  console.error("❌ Unexpected error:", error);
  process.exit(1);
});
