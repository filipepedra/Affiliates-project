export const WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME =
  "notifications/whatsapp.interaction.received" as const;

export type WhatsAppInteractionReceivedEventData = {
  token: string;
  rawBodyHash: string;
};
