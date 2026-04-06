export const MOBILE_COPY = {
  actions: {
    retry: "Tentar novamente",
    retryBridgeSync: "Sincronizar sessao",
    signInAgain: "Entrar novamente",
    signInWithGoogle: "Continuar com Google",
    signInWithApple: "Continuar com Apple",
  },
  errors: {
    bootstrapTitle: "Nao foi possivel iniciar o app",
    webviewLoadFailure: "Nao foi possivel carregar o app. Tente novamente.",
    runtimeMissingConfig: "A configuracao do app esta incompleta.",
    runtimeInvalidConfig: "A configuracao do app esta invalida.",
    runtimeLocalhostBlocked:
      "Esta versao do app nao permite URL local. Use um dominio valido.",
    nativeSignInFailed:
      "Nao foi possivel concluir o login nativo. Tente novamente.",
    bridgeSyncFailed:
      "Nao foi possivel sincronizar a sessao com a web. Tente novamente.",
    bridgeSyncAuthFailed:
      "Nao foi possivel validar sua sessao. Entre novamente para continuar.",
  },
  states: {
    loading: "Carregando...",
    preparingAuth: "Preparando autenticacao...",
    syncingSession: "Sincronizando sua sessao...",
    signInTitle: "Entre para continuar",
    signInSubtitle:
      "Use o login nativo para continuar com seguranca e abrir sua sessao no app.",
  },
} as const;
