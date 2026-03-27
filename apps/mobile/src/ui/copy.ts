export const MOBILE_COPY = {
  actions: {
    retry: "Tentar novamente",
  },
  errors: {
    bootstrapTitle: "Nao foi possivel iniciar o app",
    webviewLoadFailure: "Nao foi possivel carregar o app. Tente novamente.",
    runtimeMissingConfig: "A configuracao do app esta incompleta.",
    runtimeInvalidConfig: "A configuracao do app esta invalida.",
    runtimeLocalhostBlocked:
      "Esta versao do app nao permite URL local. Use um dominio valido.",
  },
  states: {
    loading: "Carregando...",
  },
} as const;
