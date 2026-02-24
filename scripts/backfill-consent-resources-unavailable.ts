#!/usr/bin/env tsx

import "./load-env";

import { prisma } from "@/lib/prisma";
import { ConsentStatus, ResourceStatus } from "@prisma/client";

async function main() {
  const consentsScanned = await prisma.consent.count({
    where: {
      status: {
        not: ConsentStatus.AUTHORISED,
      },
    },
  });

  const consentsWithUpdates = await prisma
    .$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(DISTINCT r."consentId")::bigint AS count
      FROM "Resource" r
      INNER JOIN "Consent" c ON c."consentId" = r."consentId"
      WHERE r."status" <> ${ResourceStatus.UNAVAILABLE}
        AND c."status" <> ${ConsentStatus.AUTHORISED}
    `
    .then(rows => Number(rows[0]?.count ?? 0));

  const resourcesUpdated = await prisma.resource.updateMany({
    where: {
      status: {
        not: ResourceStatus.UNAVAILABLE,
      },
      consent: {
        status: {
          not: ConsentStatus.AUTHORISED,
        },
      },
    },
    data: {
      status: ResourceStatus.UNAVAILABLE,
    },
  });

  const availableResourcesLinkedToNonAuthorised = await prisma.resource.count({
    where: {
      status: ResourceStatus.AVAILABLE,
      consent: {
        status: {
          not: ConsentStatus.AUTHORISED,
        },
      },
    },
  });

  console.log("Backfill completed.");
  console.log(`Consents scanned: ${consentsScanned}`);
  console.log(`Consents updated: ${consentsWithUpdates}`);
  console.log(`Resources updated: ${resourcesUpdated.count}`);
  console.log(
    `Available resources linked to non-authorised consents: ${availableResourcesLinkedToNonAuthorised}`
  );
}

main()
  .catch(error => {
    console.error("Backfill failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
