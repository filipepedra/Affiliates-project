import { z } from "zod";

export const UserSchema = z
  .object({
    id: z.string(),
    clerkId: z.string(),
    email: z.string(),
    name: z.string().nullable(),
    cpf: z.string(),
    createdAt: z.date(),
    updatedAt: z.date(),
  })
  .transform((user) => ({
    id: user.id,
    clerkId: user.clerkId,
    email: user.email,
    name: user.name,
    cpf: user.cpf,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    cpfNumbers: user.cpf.replace(/\D/g, ""),
  }));

export type SerializedUser = z.infer<typeof UserSchema>;

export const serializeUser = (
  user: z.input<typeof UserSchema>,
): SerializedUser => {
  return UserSchema.parse(user);
};
