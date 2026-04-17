import { z } from "zod";

export const AdminUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  monthStartDay: z.number().min(1).max(28).default(1),
});

export type SerializedAdminUser = z.infer<typeof AdminUserSchema>;

export const serializeAdminUser = (
  user: z.input<typeof AdminUserSchema>
): SerializedAdminUser => {
  return AdminUserSchema.parse(user);
};
