import { WebView } from 'react-native-webview';
import { View, StatusBar } from 'react-native';
import { ActivityIndicator } from 'react-native';

export default function App() {
  return (
    <View style={{ flex: 1 }}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <WebView
        source={{ uri: 'https://app.useteller.com.br/demo-login' }}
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
