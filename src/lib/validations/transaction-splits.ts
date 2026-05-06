import { z } from "zod";
import { TOTAL_BASIS_POINTS } from "@/lib/transaction-splits";
import { manualTransactionCreateSchema } from "@/lib/validations/manual-transactions";

const nonEmptyString = z.string().trim().min(1);
export const MAX_SPLIT_SETTLEMENT_AMOUNT_CENTS = 10_000_000;
const allowedGroupIcons = new Set([
  "users",
  "home",
  "family",
  "company",
  "work",
  "pet",
  "travel",
  "food",
  "shopping",
  "car",
  "plane",
  "football",
  "gym",
  "party",
  "games",
  "study",
]);

// Validation for group names: max length, no HTML tags
const groupNameSchema = z
  .string()
  .trim()
  .min(1, "Nome é obrigatório")
  .max(100, "Nome deve ter no máximo 100 caracteres")
  .refine(value => !/<[^>]*>/g.test(value), "Nome não pode conter tags HTML");

// Validation for group icons: max length, basic emoji/text validation
// Icons are typically single emoji or short strings
const groupIconSchema = z
  .string()
  .trim()
  .min(1, "Ícone é obrigatório")
  .max(10, "Ícone deve ter no máximo 10 caracteres")
  .refine(value => !/<[^>]*>/g.test(value), "Ícone não pode conter tags HTML")
  .refine(
    value => allowedGroupIcons.has(value.toLowerCase()),
    "Ícone inválido"
  );

export const createGroupSchema = z.object({
  name: groupNameSchema,
  icon: groupIconSchema,
});

export const updateGroupSchema = z
  .object({
    name: groupNameSchema.optional(),
    icon: groupIconSchema.optional(),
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
  nextOwnerUserId: nonEmptyString.optional(),
});

export const generateSplitGroupPixCodeSchema = z.object({
  recipientMemberId: nonEmptyString,
  keyType: z.enum(["cpf", "email"]),
  amountCents: z
    .number()
    .int()
    .positive()
    .max(
      MAX_SPLIT_SETTLEMENT_AMOUNT_CENTS,
      "Valor do acerto excede o limite permitido"
    ),
});

export const transactionSplitParticipantSchema = z.object({
  userId: nonEmptyString,
  shareBps: z.number().int().min(0).max(TOTAL_BASIS_POINTS).optional(),
});

const createTransactionSplitBaseSchema = {
  groupId: nonEmptyString,
  participants: z.array(transactionSplitParticipantSchema).min(1),
  useDefaultWeights: z.boolean().optional(),
};

export const createTransactionSplitSchema = z
  .union([
    z.object({
      ...createTransactionSplitBaseSchema,
      source: z.literal("manual"),
      manualTransaction: manualTransactionCreateSchema,
    }),
    z.object({
      ...createTransactionSplitBaseSchema,
      source: z.literal("existing").optional(),
      unifiedTransactionId: nonEmptyString,
    }),
  ])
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

    if (total !== TOTAL_BASIS_POINTS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `A soma de shareBps deve ser ${TOTAL_BASIS_POINTS}`,
        path: ["participants"],
      });
    }
  });
