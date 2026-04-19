/** @jest-environment node */

import {
  signWhatsAppWeeklyDigestInteractionToken,
  verifyWhatsAppWeeklyDigestInteractionToken,
} from "./interaction-token";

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
});
