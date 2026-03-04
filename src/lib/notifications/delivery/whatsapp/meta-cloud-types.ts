export type MetaCloudTemplateLanguageCode = "pt_BR";

export type MetaCloudConfig = {
  apiBaseUrl: string;
  apiVersion: string;
  phoneNumberId: string;
  accessToken: string;
  weeklyDigestTemplateName: string;
  requestTimeoutMs: number;
};

export type MetaCloudTemplateMapping = {
  providerTemplateName: string;
  providerLanguage: MetaCloudTemplateLanguageCode;
  bodyText: string;
};

export type MetaCloudTemplateParameter = {
  type: "text";
  text: string;
};

export type MetaCloudSendRequest = {
  messaging_product: "whatsapp";
  to: string;
  type: "template";
  biz_opaque_callback_data: string;
  template: {
    name: string;
    language: {
      code: MetaCloudTemplateLanguageCode;
    };
    components: Array<{
      type: "body";
      parameters: [MetaCloudTemplateParameter];
    }>;
  };
};

export type MetaCloudSuccessResponse = {
  messaging_product?: string;
  contacts?: Array<{
    input?: string;
    wa_id?: string;
  }>;
  messages?: Array<{
    id?: string;
  }>;
  fbtrace_id?: string;
};

export type MetaCloudErrorResponse = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
  fbtrace_id?: string;
};
