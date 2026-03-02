import { NotificationContactSource } from "@prisma/client";
import type { PhoneResolutionSource } from "../phone-resolver";

export function mapPhoneResolutionSourceToContactSource(
  source: PhoneResolutionSource
): NotificationContactSource | null {
  if (source === "clerk") {
    return NotificationContactSource.CLERK;
  }

  if (source === "user_input") {
    return NotificationContactSource.USER_INPUT;
  }

  return null;
}
