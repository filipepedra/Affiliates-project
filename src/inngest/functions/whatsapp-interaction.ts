import { handleWeeklyDigestInteraction } from "@/lib/notifications/control-plane/weekly-digest-interaction";
import {
  WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME,
  type WhatsAppInteractionReceivedEventData,
} from "@/lib/notifications/control-plane/weekly-digest-interaction-events";
import { inngest } from "../client";

function requireInteractionSecret(
  env: NodeJS.ProcessEnv = process.env
): string {
  const value = env.WHATSAPP_INTERACTION_SIGNING_SECRET?.trim();
  if (!value) {
    throw new Error("Missing WHATSAPP_INTERACTION_SIGNING_SECRET");
  }

  return value;
}

function parseInteractionEventData(
  eventData: unknown
): WhatsAppInteractionReceivedEventData {
  if (!eventData || typeof eventData !== "object") {
    throw new Error("Invalid interaction event payload");
  }

  const token = (eventData as { token?: unknown }).token;
  const rawBodyHash = (eventData as { rawBodyHash?: unknown }).rawBodyHash;
  if (typeof token !== "string" || typeof rawBodyHash !== "string") {
    throw new Error("Invalid interaction event payload");
  }

  return { token, rawBodyHash };
}

export async function processWhatsAppInteractionReceived(params: {
  payload: WhatsAppInteractionReceivedEventData;
  interactionSecret: string;
}) {
  return handleWeeklyDigestInteraction({
    token: params.payload.token,
    rawBodyHash: params.payload.rawBodyHash,
    secret: params.interactionSecret,
  });
}

export const whatsappInteractionReceived = inngest.createFunction(
  {
    id: "notifications-whatsapp-interaction-received",
    name: "Notifications WhatsApp Interaction Received",
    retries: 2,
  },
  { event: WHATSAPP_INTERACTION_RECEIVED_EVENT_NAME },
  async ({ event }) => {
    const payload = parseInteractionEventData(
      (event as { data?: unknown }).data ?? null
    );

    const result = await processWhatsAppInteractionReceived({
      payload,
      interactionSecret: requireInteractionSecret(),
    });

    return {
      ok: true,
      status: result.status,
    };
  }
);
