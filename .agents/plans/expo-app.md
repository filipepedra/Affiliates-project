# Plano: Criar App Expo com WebView

## Objetivo

Criar um app Expo dentro do projeto atual (pasta `expo/`) que carrega o web app existente via WebView.

## Passos

### 1. Criar projeto Expo

```bash
npx create-expo-app expo --template blank-typescript
```

### 2. Instalar dependência WebView

```bash
cd expo && npx expo install react-native-webview
```

### 3. Configurar App.tsx

Substituir conteúdo do `expo/App.tsx`:

```tsx
import { WebView } from "react-native-webview";
import { SafeAreaView, ActivityIndicator, View } from "react-native";

export default function App() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#000" }}>
      <WebView
        source={{ uri: "https://app.useteller.com.br/" }}
        startInLoadingState={true}
        renderLoading={() => (
          <View
            style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
          >
            <ActivityIndicator size="large" />
          </View>
        )}
      />
    </SafeAreaView>
  );
}
```

### 4. Configurar app.json

Ajustar metadados básicos:

- `name` e `slug` do app
- `icon` e `splash` (pode usar assets temporários inicialmente)
- `ios.bundleIdentifier` e `android.package`

### 5. Adicionar ao .gitignore raiz (se necessário)

Verificar se precisa ignorar `expo/node_modules`, etc.

## Arquivos a criar/modificar

- `expo/` - novo diretório (criado pelo create-expo-app)
- `expo/App.tsx` - componente principal com WebView
- `expo/app.json` - configuração do app

## Verificação

1. Rodar `cd expo && npx expo start`
2. Escanear QR code no Expo Go
3. Confirmar que o web app carrega corretamente no WebView

## Observações

- URL configurada: `https://app.useteller.com.br/`
- Para testar mudanças no web app localmente, pode trocar temporariamente para o IP da máquina (ex: `http://192.168.x.x:3000`)
