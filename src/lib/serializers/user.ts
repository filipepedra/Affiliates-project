import { AccessLevel } from "@prisma/client";
import { z } from "zod";

export const UserSchema = z
  .object({
    id: z.string(),
    clerkId: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    imageUrl: z.string().nullable(),
    cpf: z.string(),
    createdAt: z.date(),
    updatedAt: z.date(),
    accessLevel: z.nativeEnum(AccessLevel),
    monthStartDay: z.number().min(1).max(28).default(1),
  })
  .transform(user => ({
    id: user.id,
    clerkId: user.clerkId,
    email: user.email,
    name: user.name,
    imageUrl: user.imageUrl,
    cpf: user.cpf,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    cpfNumbers: user.cpf.replace(/\D/g, ""),
    accessLevel: user.accessLevel,
    monthStartDay: user.monthStartDay,
  }));

export type SerializedUser = z.infer<typeof UserSchema>;

export const serializeUser = (
  user: z.input<typeof UserSchema>
): SerializedUser => {
  return UserSchema.parse(user);
};
