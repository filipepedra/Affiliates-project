import type {
  ClerkPhoneSourcePort,
  ClerkPhoneCandidatesResult,
} from "@/lib/notifications/ports";

export const PHONE_RESOLUTION_REASONS = [
  "CLERK_PHONE_MISSING",
  "CLERK_PHONE_INVALID",
  "CLERK_PHONE_PRESENT",
  "USER_PHONE_MISSING",
  "USER_PHONE_INVALID",
  "USER_PHONE_PRESENT",
  "WHATSAPP_OPT_IN_PRESENT",
  "WHATSAPP_OPT_IN_MISSING",
  "PHONE_RESOLVED_FROM_CLERK",
  "PHONE_RESOLVED_FROM_USER_INPUT",
  "PHONE_UNRESOLVED",
] as const;

export type PhoneResolutionReasonCode =
  (typeof PHONE_RESOLUTION_REASONS)[number];

export type PhoneResolutionSource = "clerk" | "user_input" | "none";

export type PhoneResolutionStatus = "resolved" | "unresolved" | "invalid";

export type PhoneResolutionConsentState = "opted_in" | "opted_out" | "unknown";

export type PhoneResolutionDiagnostics = {
  clerkLookupStatus: ClerkPhoneCandidatesResult["status"];
  hasClerkCandidate: boolean;
  hasFallbackCandidate: boolean;
  attemptedFallback: boolean;
};

export type ResolveUserPhoneInput = {
  userId: string;
  clerkUserId: string | null;
  fallbackUserPhone: string | null;
  whatsappOptIn: boolean | null;
};

export type NormalizePhoneResult =
  | { status: "normalized"; phoneE164: string }
  | { status: "empty" }
  | { status: "invalid" };

export type ResolveUserPhoneDeps = {
  clerkPhoneSource: ClerkPhoneSourcePort;
  normalizePhone: (raw: string | null) => NormalizePhoneResult;
};

export type ResolveUserPhoneRequiredDeps = Pick<
  ResolveUserPhoneDeps,
  "clerkPhoneSource"
>;

export type ResolveUserPhoneOptionalDeps = Partial<
  Omit<ResolveUserPhoneDeps, "clerkPhoneSource">
>;

export type ResolveUserPhoneOutput = {
  phoneE164: string | null;
  source: PhoneResolutionSource;
  status: PhoneResolutionStatus;
  reasons: PhoneResolutionReasonCode[];
  consentState: PhoneResolutionConsentState;
  diagnostics?: PhoneResolutionDiagnostics;
};
