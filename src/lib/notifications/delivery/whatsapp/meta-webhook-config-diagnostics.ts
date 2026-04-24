import { getMetaCloudConfigSafeDiagnostics } from "./meta-cloud-config";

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

  return {
    ...baseDiagnostics,
    missingKeys: [
      ...baseDiagnostics.missingKeys,
      ...webhookDiagnostics.missingKeys.filter(
        key => !baseDiagnostics.missingKeys.includes(key)
      ),
    ],
    invalidKeys: [
      ...baseDiagnostics.invalidKeys,
      ...webhookDiagnostics.invalidKeys.filter(
        key => !baseDiagnostics.invalidKeys.includes(key)
      ),
    ],
  };
}
