import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);

export const createGroupSchema = z.object({
  name: nonEmptyString,
  icon: nonEmptyString,
});

export const updateGroupSchema = z
  .object({
    name: nonEmptyString.optional(),
    icon: nonEmptyString.optional(),
  })
  .refine(data => data.name || data.icon, {
    message: "Informe nome ou ícone",
  });

export const inviteMemberSchema = z.object({
  email: z.string().email(),
});

export const acceptInviteSchema = z.object({
  token: nonEmptyString,
});

export const removeMemberSchema = z.object({
  userId: nonEmptyString,
});

export const transactionSplitParticipantSchema = z.object({
  userId: nonEmptyString,
  shareBps: z.number().int().min(1).max(10000).optional(),
});

export const createTransactionSplitSchema = z
  .object({
    unifiedTransactionId: nonEmptyString,
    groupId: nonEmptyString,
    participants: z.array(transactionSplitParticipantSchema).min(2),
    useDefaultWeights: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const ids = data.participants.map(participant => participant.userId);
    const uniqueIds = new Set(ids);
    if (uniqueIds.size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Participantes duplicados",
        path: ["participants"],
      });
      return;
    }

    if (data.useDefaultWeights) {
      const hasShare = data.participants.some(
        participant => participant.shareBps !== undefined
      );
      if (hasShare) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Não envie shareBps quando usar pesos padrão",
          path: ["participants"],
        });
      }
      return;
    }

    const missingShare = data.participants.some(
      participant => participant.shareBps === undefined
    );
    if (missingShare) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "shareBps é obrigatório para todos os participantes",
        path: ["participants"],
      });
      return;
    }

    const total = data.participants.reduce(
      (sum, participant) => sum + (participant.shareBps ?? 0),
      0
    );

    if (total !== 10000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A soma de shareBps deve ser 10000",
        path: ["participants"],
      });
    }
  });
