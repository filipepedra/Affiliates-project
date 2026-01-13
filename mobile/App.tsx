import { WebView } from 'react-native-webview';
import { View, StatusBar } from 'react-native';
import { ActivityIndicator } from 'react-native';

export default function App() {
  return (
    <View style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      {/* IMPORTANTE: esta URL local é só para testes/ocupação durante desenvolvimento. 
          Após validar o app no emulador ou no dispositivo com o frontend rodando em http://192.168.0.101:3000
          (ou o endereço da sua máquina), volte para 'https://app.useteller.com.br/demo-login' antes de subir qualquer build ou
          compartilhar o wrapper com outras pessoas. */}
      <WebView
        source={{
          uri: 'http://192.168.0.101:3000',
        }}
        startInLoadingState={true}
        renderLoading={() => (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            <ActivityIndicator size="large" />
          </View>
        )}
      />
    </View>
  );
}
