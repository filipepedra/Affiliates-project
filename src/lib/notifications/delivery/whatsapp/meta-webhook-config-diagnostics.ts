import { getMetaCloudConfigSafeDiagnostics } from "./meta-cloud-config";

export function isValidWabaId(value: string | undefined): boolean {
  const trimmed = value?.trim();
  return Boolean(trimmed && /^\d+$/.test(trimmed));
}

type WebhookSecretDiagnostics = {
  missingKeys: string[];
  invalidKeys: string[];
};

export function getWebhookSecretDiagnostics(
  env: NodeJS.ProcessEnv = process.env
): WebhookSecretDiagnostics {
  const diagnostics: WebhookSecretDiagnostics = {
    missingKeys: [],
    invalidKeys: [],
  };

  const requiredKeys = [
    "WHATSAPP_META_WEBHOOK_VERIFY_TOKEN",
    "WHATSAPP_META_APP_SECRET",
  ] as const;

  for (const key of requiredKeys) {
    const rawValue = env[key];
    const trimmedValue = rawValue?.trim() ?? "";

    if (!trimmedValue) {
      diagnostics.missingKeys.push(key);
      continue;
    }

    if (rawValue !== trimmedValue || trimmedValue.length < 8) {
      diagnostics.invalidKeys.push(key);
    }
  }

  return diagnostics;
}

function getWabaIdDiagnostics(env: NodeJS.ProcessEnv): {
  missingKeys: string[];
  invalidKeys: string[];
} {
  const wabaId = env.WHATSAPP_META_WABA_ID?.trim();
  if (!wabaId) {
    return { missingKeys: ["WHATSAPP_META_WABA_ID"], invalidKeys: [] };
  }
  if (!isValidWabaId(wabaId)) {
    return { missingKeys: [], invalidKeys: ["WHATSAPP_META_WABA_ID"] };
  }
  return { missingKeys: [], invalidKeys: [] };
}

export function getMergedMetaCloudConfigDiagnostics(
  env: NodeJS.ProcessEnv = process.env
) {
  const baseDiagnostics = getMetaCloudConfigSafeDiagnostics(env);
  const webhookDiagnostics = getWebhookSecretDiagnostics(env);
  const wabaDiagnostics = getWabaIdDiagnostics(env);

  const allMissing = [
    ...baseDiagnostics.missingKeys,
    ...webhookDiagnostics.missingKeys,
    ...wabaDiagnostics.missingKeys,
  ];
  const allInvalid = [
    ...baseDiagnostics.invalidKeys,
    ...webhookDiagnostics.invalidKeys,
    ...wabaDiagnostics.invalidKeys,
  ];

  return {
    ...baseDiagnostics,
    missingKeys: [...new Set(allMissing)],
    invalidKeys: [...new Set(allInvalid)],
  };
}
