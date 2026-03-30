import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin/utils";
import { ConsentStatus } from "@prisma/client";
import {
  AdminBannerUserConsentGroup,
  AdminBannerUserRecord,
  formatInstitutionLabel,
} from "@/lib/admin/banner-users";

export const dynamic = "force-dynamic";

type ConsentGroupAccumulator = {
  institutionNames: Set<string>;
  accountTypes: Set<string>;
  rejectedConsentsCount: number;
  lastRejectedAtMs: number;
  consentIds: string[];
};

type UserAccumulator = {
  userId: string;
  email: string;
  name: string | null;
  totalRejectedConsents: number;
  lastRejectedAtMs: number;
  consentGroups: Map<string, ConsentGroupAccumulator>;
};

const normalizeInstitutionName = (consent: {
  organizationName: string | null;
  brandId: string | null;
  clientId: string | null;
  consentId: string;
}) => {
  const trimmed = consent.organizationName?.trim();
  if (trimmed) {
    return trimmed;
  }

  return (
    consent.brandId || consent.clientId || consent.consentId || "Instituição"
  );
};

export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const parsedLimit = parseInt(limitParam ?? "50", 10);
  const limit = Math.min(
    Math.max(Number.isNaN(parsedLimit) ? 50 : parsedLimit, 1),
    200
  );

  try {
    const consents = await prisma.consent.findMany({
      where: { status: ConsentStatus.REJECTED },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
        userAccountAccesses: {
          select: {
            account: {
              select: {
                type: true,
              },
            },
          },
        },
      },
    });

    const nonRejectedConsents = await prisma.consent.findMany({
      where: {
        status: {
          not: ConsentStatus.REJECTED,
        },
      },
      select: {
        userId: true,
        organizationName: true,
        brandId: true,
        clientId: true,
        consentId: true,
      },
    });
    const excludedKeys = new Set<string>();
    nonRejectedConsents.forEach(consent => {
      const institutionName = normalizeInstitutionName({
        organizationName: consent.organizationName,
        brandId: consent.brandId,
        clientId: consent.clientId,
        consentId: consent.consentId,
      });

      const key = consent.userId + "::" + institutionName;
      excludedKeys.add(key);
    });

    const users = new Map<string, UserAccumulator>();

    consents.forEach(consent => {
      if (!consent.user) {
        return;
      }

      const institutionName = normalizeInstitutionName({
        organizationName: consent.organizationName,
        brandId: consent.brandId,
        clientId: consent.clientId,
        consentId: consent.consentId,
      });

      const key = consent.userId + "::" + institutionName;
      if (excludedKeys.has(key)) {
        return;
      }

      const userEntry = users.get(consent.userId);
      if (!userEntry) {
        users.set(consent.userId, {
          userId: consent.user.id,
          email: consent.user.email,
          name: consent.user.name,
          totalRejectedConsents: 0,
          lastRejectedAtMs: 0,
          consentGroups: new Map(),
        });
      }

      const user = users.get(consent.userId)!;
      user.totalRejectedConsents += 1;
      user.lastRejectedAtMs = Math.max(
        user.lastRejectedAtMs,
        consent.statusUpdateDateTime.getTime()
      );

      const group = user.consentGroups.get(institutionName);
      const accountTypes = consent.userAccountAccesses
        .map(access => access.account.type)
        .filter((type): type is string => Boolean(type));

      if (group) {
        group.institutionNames.add(institutionName);
        accountTypes.forEach(type => group.accountTypes.add(type));
        group.rejectedConsentsCount += 1;
        group.lastRejectedAtMs = Math.max(
          group.lastRejectedAtMs,
          consent.statusUpdateDateTime.getTime()
        );
        group.consentIds.push(consent.consentId);
      } else {
        user.consentGroups.set(institutionName, {
          institutionNames: new Set([institutionName]),
          accountTypes: new Set(accountTypes),
          rejectedConsentsCount: 1,
          lastRejectedAtMs: consent.statusUpdateDateTime.getTime(),
          consentIds: [consent.consentId],
        });
      }
    });

    const data: AdminBannerUserRecord[] = Array.from(users.values())
      .map(user => {
        const consentGroups: AdminBannerUserConsentGroup[] = Array.from(
          user.consentGroups.values()
        ).map(group => {
          const institutionNames = Array.from(group.institutionNames);
          return {
            institutionLabel: formatInstitutionLabel(institutionNames),
            institutionNames,
            accountTypes: Array.from(group.accountTypes).sort(),
            rejectedConsentsCount: group.rejectedConsentsCount,
            lastRejectedAt: new Date(group.lastRejectedAtMs).toISOString(),
            consentIds: [...group.consentIds],
          };
        });

        return {
          userId: user.userId,
          email: user.email,
          name: user.name,
          lastRejectedAt: new Date(user.lastRejectedAtMs).toISOString(),
          totalRejectedConsents: user.totalRejectedConsents,
          consentGroups,
        };
      })
      .sort((a, b) => b.lastRejectedAt.localeCompare(a.lastRejectedAt))
      .slice(0, limit);

    return NextResponse.json({
      success: true,
      data,
      count: users.size,
    });
  } catch (error) {
    console.error("Error fetching admin banner users:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Erro ao buscar usuários com banner ativo",
      },
      { status: 500 }
    );
  }
}
