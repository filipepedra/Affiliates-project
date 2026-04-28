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

export function getMergedMetaCloudConfigDiagnostics(
  env: NodeJS.ProcessEnv = process.env
) {
  const baseDiagnostics = getMetaCloudConfigSafeDiagnostics(env);
  const webhookDiagnostics = getWebhookSecretDiagnostics(env);

  const allMissing = [
    ...baseDiagnostics.missingKeys,
    ...webhookDiagnostics.missingKeys,
  ];
  const allInvalid = [
    ...baseDiagnostics.invalidKeys,
    ...webhookDiagnostics.invalidKeys,
  ];

  return {
    ...baseDiagnostics,
    missingKeys: [...new Set(allMissing)],
    invalidKeys: [...new Set(allInvalid)],
  };
}
