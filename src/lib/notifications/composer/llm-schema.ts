import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

export const notificationComposerModelOutputSchema = z.object({
  title: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  highlights: z
    .array(
      z.object({
        id: z.string().trim().min(1).optional(),
        text: z.string().trim().min(1),
      })
    )
    .min(1)
    .max(3),
  cta: z
    .object({
      label: z.string().trim().min(1),
      actionKey: z.string().trim().min(1),
    })
    .optional(),
});

export type NotificationComposerModelOutput = z.infer<
  typeof notificationComposerModelOutputSchema
>;

export const notificationComposerModelOutputJsonSchema = zodToJsonSchema(
  notificationComposerModelOutputSchema,
  {
    target: "openApi3",
    $refStrategy: "none",
  }
);
