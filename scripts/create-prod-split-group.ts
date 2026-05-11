import { PrismaClient } from "@prisma/client";
import { randomBytes } from "crypto";
import * as dotenv from "dotenv";

dotenv.config();

function requireArg(flag: string) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || !process.argv[idx + 1]) return null;
  return String(process.argv[idx + 1]);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const prodUrl = process.env.PROD_DATABASE_URL;
  if (!prodUrl) {
    throw new Error("PROD_DATABASE_URL is missing (expected in .env or env).");
  }

  if (!process.argv.includes("--i-understand-this-writes-to-prod")) {
    console.error(
      "Safety flag required: add --i-understand-this-writes-to-prod to confirm you intend to write to the production database."
    );
    process.exit(2);
  }

  const name = requireArg("--name");
  const icon = requireArg("--icon");
  const ownerEmail = requireArg("--owner-email");
  const participantEmail = requireArg("--participant-email");

  if (!name || !icon || !ownerEmail || !participantEmail) {
    // Keep the usage short and deterministic for operational runs.
    // Note: do not print any env var values (safety).
    console.error(
      "Usage: tsx scripts/create-prod-split-group.ts --name <name> --icon <icon> --owner-email <email> --participant-email <email> --i-understand-this-writes-to-prod"
    );
    process.exit(2);
  }

  console.warn(
    `[PROD WRITE] About to create split group in PRODUCTION.\n  owner: ${ownerEmail}\n  participant: ${participantEmail}\n  name: ${name}\n  icon: ${icon}\n\nProceeding in 5 seconds — Ctrl+C to abort.`
  );
  await sleep(5000);
  console.log(
    `[PROD WRITE] Started at ${new Date().toISOString()} by pid=${process.pid}`
  );

  const prisma = new PrismaClient({
    datasources: { db: { url: prodUrl } },
  });

  try {
    const owner = await prisma.user.findFirst({
      where: { email: { equals: ownerEmail, mode: "insensitive" } },
      select: { id: true, email: true },
    });
    if (!owner) {
      throw new Error(`Owner user not found for email: ${ownerEmail}`);
    }

    const participant = await prisma.user.findFirst({
      where: { email: { equals: participantEmail, mode: "insensitive" } },
      select: { id: true, email: true },
    });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const token = randomBytes(32).toString("base64url");

    const result = await prisma.$transaction(async tx => {
      const group = await tx.splitGroup.create({
        data: {
          name,
          icon,
          createdByUserId: owner.id,
          members: {
            create: {
              userId: owner.id,
              role: "OWNER",
              status: "ACTIVE",
              joinedAt: new Date(),
            },
          },
        },
        select: { id: true, name: true, icon: true },
      });

      const invitation = await tx.splitGroupInvitation.create({
        data: {
          groupId: group.id,
          email: participantEmail,
          token,
          invitedByUserId: owner.id,
          expiresAt,
        },
        select: { id: true, groupId: true, email: true, status: true },
      });

      const member = participant
        ? await tx.splitGroupMember.upsert({
            where: {
              groupId_userId: {
                groupId: group.id,
                userId: participant.id,
              },
            },
            create: {
              groupId: group.id,
              userId: participant.id,
              role: "MEMBER",
              status: "INVITED",
            },
            update: {
              role: "MEMBER",
              status: "INVITED",
              leftAt: null,
            },
            select: { id: true, userId: true, status: true, role: true },
          })
        : null;

      return { group, invitation, member };
    });

    // Do not print the invitation token.
    console.log(
      JSON.stringify(
        {
          success: true,
          groupId: result.group.id,
          invitationId: result.invitation.id,
          participantUserId: result.member?.userId ?? null,
          participantMemberStatus: result.member?.status ?? null,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => {
  console.error(String(err?.message ?? err));
  process.exit(1);
});
