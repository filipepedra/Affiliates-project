import { z } from "zod";
import { ConsentStatus, DocumentType } from "@prisma/client";

export const ConsentSchema = z
  .object({
    id: z.string(),
    consentId: z.string(),
    consentIdUrn: z.string(),
    status: z.nativeEnum(ConsentStatus).nullable(),
    statusUpdateDateTime: z.date(),
    permissions: z.array(z.string()),
    creationDateTime: z.date(),
    expirationDateTime: z.date().nullable().optional(),
    loggedUserDocumentId: z.string().nullable(),
    loggedUserRel: z.nativeEnum(DocumentType).nullable(),
    kind: z.string().nullable(),
    brandId: z.string().nullable(),
    clientId: z.string().nullable(),
    organizationName: z.string().nullable(),
    organizationLogo: z.string().nullable(),
    consentTerm: z.number().nullable(),
    consentTermUnit: z.string().nullable(),
  })
  .transform(consent => ({
    // Preserve canonical identifiers for downstream services (backend sync uses consentId)
    consentId: consent.consentId,
    consentIdUrn: consent.consentIdUrn,
    // Backwards-compatible aliases used by frontend
    id: consent.consentId,
    urn: consent.consentIdUrn,
    status: consent.status,
    statusUpdatedAt: consent.statusUpdateDateTime,
    createdAt: consent.creationDateTime,
    expiresAt: consent.expirationDateTime ?? null,
    permissions: consent.permissions,
    brandId: consent.brandId,
    clientId: consent.clientId,
    kind: consent.kind,
    term: consent.consentTerm
      ? {
          value: consent.consentTerm,
          unit: consent.consentTermUnit,
        }
      : null,
    user: {
      documentId: consent.loggedUserDocumentId,
      documentType: consent.loggedUserRel,
    },
    organization: {
      name: consent.organizationName,
      logo: consent.organizationLogo,
    },
  }));

export type SerializedConsent = z.infer<typeof ConsentSchema>;

export const serializeConsent = (
  consent: z.input<typeof ConsentSchema>
): SerializedConsent => {
  return ConsentSchema.parse(consent);
};
