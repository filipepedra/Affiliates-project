export const MOBILE_COPY = {
  actions: {
    retry: "Tentar novamente",
    retryBridgeSync: "Sincronizar sessao",
    reloadApp: "Recarregar app",
    signInAgain: "Entrar novamente",
    signInWithGoogle: "Entrar com Google",
    signInWithApple: "Entrar com Apple",
    viewPrivacyPolicy: "Política de Privacidade",
  },
  links: {
    privacyPolicy:
      "https://www.useteller.com.br/politica-de-privacidade/index.html",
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
    nativeSignInDiagnosticTitle: "Envie este codigo para investigarmos o erro:",
    bridgeSyncFailed:
      "Nao foi possivel sincronizar a sessao com a web. Tente novamente.",
    bridgeSyncAuthFailed:
      "Nao foi possivel validar sua sessao. Entre novamente para continuar.",
  },
  states: {
    loading: "Carregando...",
    preparingAuth: "Preparando autenticacao...",
    syncingSession: "Sincronizando sua sessao...",
    signInTitle: "O Primeiro app de financas inteligente",
    signInSubtitle:
      "Organize suas finanças em apenas um aplicativo, sem planilha e sem estresse.",
  },
} as const;
