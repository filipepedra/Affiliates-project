# iOS Privacy Manifest (PrivacyInfo.xcprivacy)

## Overview

A Apple exige desde Spring 2024 que todos os apps submetidos ao App Store incluam um `PrivacyInfo.xcprivacy` declarando quais APIs do sistema são acessadas e por qual razão técnica. Este arquivo é diferente da Política de Privacidade exibida ao usuário — é um XML técnico dentro do binário do app lido automaticamente durante o App Review.

Referências oficiais:
- [Privacy manifest files](https://developer.apple.com/documentation/bundleresources/privacy_manifest_files)
- [Describing use of required reason APIs](https://developer.apple.com/documentation/bundleresources/privacy_manifest_files/describing_use_of_required_reason_api)

---

## Como o manifest é gerado (projeto Managed Expo)

O Teller mobile é um projeto **managed Expo** (sem pasta `ios/` no repositório). O `PrivacyInfo.xcprivacy` é gerado automaticamente durante `expo prebuild` / `eas build` e descartado após o build — não versionamos o arquivo diretamente.

O Expo SDK 54 gera um manifest base para suas próprias APIs, mas **não absorve automaticamente os manifests de SDKs de terceiros instalados via npm**. Por isso, usamos o config plugin `expo-build-properties` para injetar entradas adicionais durante o prebuild.

**Config em `apps/mobile/app.json`:**
```json
"plugins": [
  [
    "expo-build-properties",
    {
      "ios": {
        "privacyManifests": {
          "NSPrivacyAccessedAPITypes": [ ... ]
        }
      }
    }
  ]
]
```

---

## Required Reason APIs declaradas

### NSPrivacyAccessedAPICategoryUserDefaults — reason CA92.1

**"Access info from the same app"** — leitura/escrita de preferências, cache de sessão, e estado de analytics persistido localmente pelo mesmo app.

SDKs cobertos:
- `@sentry/react-native` — persiste configuração e estado de envio de eventos
- `posthog-react-native` — persiste `distinct_id` e eventos em fila local
- `@react-native-async-storage/async-storage` — persiste dados do app via AsyncStorage (a implementação iOS usa `NSUserDefaults` para chaves de metadados)

### NSPrivacyAccessedAPICategoryFileTimestamp — reason C617.1

**"Access info from the same app"** — acesso a timestamps de arquivos de cache e assets gerados pelo mesmo app.

SDKs cobertos:
- `@sentry/react-native` — acessa timestamps de arquivos de envelope/cache no disco
- `expo-font` — verifica timestamps de assets de fonte carregados

---

## SDKs isentos de Required Reason

| SDK | Motivo |
|---|---|
| `expo-secure-store` | Usa Keychain Services (não é Required Reason API) |
| `react-native-webview` | WKWebView não acessa `NSUserDefaults` diretamente via JS bridge |
| `@clerk/clerk-expo` | Persistência delegada ao `expo-secure-store` (Keychain) |

---

## NSPrivacyCollectedDataTypes

> **Pendente de decisão** — ver issue #882 e `## Programmer Input Needed` do PR #883.

A chave `NSPrivacyCollectedDataTypes` no `PrivacyInfo.xcprivacy` declara dados que o **app em si** coleta diretamente (além dos SDKs, que têm seus próprios manifests embarcados). As seguintes categorias precisam ser avaliadas:

| SDK / Fluxo | Categoria Apple | Linked to user? | Used for tracking? |
|---|---|---|---|
| Clerk auth | `NSPrivacyCollectedDataTypeUserID`, `NSPrivacyCollectedDataTypeEmailAddress` | Sim | Não |
| PostHog analytics | `NSPrivacyCollectedDataTypeProductInteraction` | Via `distinct_id` | A confirmar |
| Sentry crash reports | `NSPrivacyCollectedDataTypeCrashData`, `NSPrivacyCollectedDataTypePerformanceData` | Depende da config de user context | Não |

A declaração final deve ser consistente com o **App Privacy** cadastrado no App Store Connect. Não adicionar `NSPrivacyCollectedDataTypes` quando há coleta ativa pode causar inconsistência e rejeição no review.

---

## Como verificar o manifest gerado localmente

```bash
cd apps/mobile
npm install
npx expo prebuild --platform ios --clean
cat ios/Teller/PrivacyInfo.xcprivacy
```

O XML gerado deve conter as entradas de `NSPrivacyAccessedAPICategoryUserDefaults` (CA92.1) e `NSPrivacyAccessedAPICategoryFileTimestamp` (C617.1).

---

## Manutenção

Ao adicionar um novo SDK com APIs de sistema iOS, verificar:
1. Se o SDK publica seu próprio `PrivacyInfo.xcprivacy` na pasta do framework (Cocoapods/Swift Package)
2. Se as Required Reason APIs usadas pelo SDK já estão cobertas pelas entradas existentes
3. Se o SDK coleta dados que precisam ser declarados em `NSPrivacyCollectedDataTypes`
4. Atualizar este documento com a nova entrada e o racional
