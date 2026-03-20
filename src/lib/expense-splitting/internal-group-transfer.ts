import { prisma } from "@/lib/prisma";
import { normalizeDocument } from "@/lib/transactions/unified-transactions/unified-transactions";

type MinimalUnifiedTransaction = {
  id: string;
  userId: string;
  partieCnpjCpf: string | null;
};

type MatchedGroupMember = {
  userId: string;
  name: string | null;
};

function normalizeCpf(value: string | null | undefined): string | null {
  const normalized = normalizeDocument(value ?? null);
  if (!normalized || normalized.length !== 11) {
    return null;
  }
  return normalized;
}

export async function buildActiveGroupMembersByCpf(groupId: string) {
  const members = await prisma.splitGroupMember.findMany({
    where: {
      groupId,
      status: "ACTIVE",
    },
    select: {
      userId: true,
      user: {
        select: {
          cpf: true,
          name: true,
        },
      },
    },
  });

  const byCpf = new Map<string, MatchedGroupMember[]>();
  members.forEach(member => {
    const cpf = normalizeCpf(member.user.cpf);
    if (!cpf) {
      return;
    }
    const existing = byCpf.get(cpf) ?? [];
    existing.push({
      userId: member.userId,
      name: member.user.name,
    });
    byCpf.set(cpf, existing);
  });

  return byCpf;
}

export function findInternalGroupTransferMatches({
  transactions,
  currentUserId,
  activeMembersByCpf,
}: {
  transactions: MinimalUnifiedTransaction[];
  currentUserId: string;
  activeMembersByCpf: Map<string, MatchedGroupMember[]>;
}) {
  const matchesByTransactionId = new Map<string, MatchedGroupMember>();

  transactions.forEach(transaction => {
    if (transaction.userId !== currentUserId) {
      return;
    }

    const partieCpf = normalizeCpf(transaction.partieCnpjCpf);
    if (!partieCpf) {
      return;
    }

    const candidates = (activeMembersByCpf.get(partieCpf) ?? []).filter(
      candidate => candidate.userId !== currentUserId
    );

    if (candidates.length === 0) {
      console.warn(
        "[expense-splitting][internal-transfer] PIX/member match not found",
        {
          transactionId: transaction.id,
          groupMemberCount: activeMembersByCpf.size,
          currentUserId,
        }
      );
      return;
    }

    if (candidates.length > 1) {
      console.warn(
        "[expense-splitting][internal-transfer] Ambiguous member match for CPF",
        {
          transactionId: transaction.id,
          candidateUserIds: candidates.map(candidate => candidate.userId),
          currentUserId,
        }
      );
      return;
    }

    matchesByTransactionId.set(transaction.id, candidates[0]);
  });

  return matchesByTransactionId;
}
