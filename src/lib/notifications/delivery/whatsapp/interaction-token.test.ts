/** @jest-environment node */

import { createHmac } from "crypto";
import {
  signWhatsAppWeeklyDigestInteractionToken,
  verifyWhatsAppWeeklyDigestInteractionToken,
} from "./interaction-token";

function toBase64UrlUtf8(value: string): string {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signEncodedPayload(encodedPayload: string, secret: string): string {
  const signature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  return `v1.${encodedPayload}.${signature}`;
}

describe("interaction-token", () => {
  it("signs and verifies a token", () => {
    const token = signWhatsAppWeeklyDigestInteractionToken({
      secret: "secret",
      payload: {
        v: 1,
        uid: "user-1",
        pk: "2026-W09",
        ak: "open_weekly_digest",
        exp: Date.now() + 1000,
      },
    });

    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token,
        secret: "secret",
      })
    ).toMatchObject({
      ok: true,
      payload: {
        uid: "user-1",
        pk: "2026-W09",
        ak: "open_weekly_digest",
      },
    });
  });

  it("rejects expired tokens", () => {
    const token = signWhatsAppWeeklyDigestInteractionToken({
      secret: "secret",
      payload: {
        v: 1,
        uid: "user-1",
        pk: "2026-W09",
        ak: "open_weekly_digest",
        exp: Date.now() - 1,
      },
    });

    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token,
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects malformed tokens and bad signatures", () => {
    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token: "invalid",
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "malformed" });

    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token: "v2.a.b",
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "malformed" });

    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token: "v1.invalid-json.signature",
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "signature" });

    const invalidJsonPayload = toBase64UrlUtf8("{");
    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token: signEncodedPayload(invalidJsonPayload, "secret"),
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "malformed" });

    const malformedPayload = toBase64UrlUtf8(
      JSON.stringify({ v: 1, uid: "user-1" })
    );
    expect(
      verifyWhatsAppWeeklyDigestInteractionToken({
        token: signEncodedPayload(malformedPayload, "secret"),
        secret: "secret",
      })
    ).toEqual({ ok: false, reason: "malformed" });
  });
});
