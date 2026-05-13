/** @jest-environment node */

import {
  signBridgeHandshake,
  verifyBridgeHandshake,
} from "../mobile-bridge-signing";

describe("mobile-bridge-signing", () => {
  const SECRET = "test-secret-32-chars-long-enough!!";

  beforeEach(() => {
    process.env.MOBILE_BRIDGE_SIGNING_SECRET = SECRET;
  });

  afterEach(() => {
    delete process.env.MOBILE_BRIDGE_SIGNING_SECRET;
    delete process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS;
    jest.useRealTimers();
  });

  describe("signBridgeHandshake", () => {
    it("returns a base64url string", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      expect(sig).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it("is deterministic for the same inputs within the same window", () => {
      const sig1 = signBridgeHandshake("hs-1", "user_abc");
      const sig2 = signBridgeHandshake("hs-1", "user_abc");
      expect(sig1).toBe(sig2);
    });

    it("produces different sigs for different handshakeIds", () => {
      expect(signBridgeHandshake("hs-1", "user_abc")).not.toBe(
        signBridgeHandshake("hs-2", "user_abc")
      );
    });

    it("produces different sigs for different clerkIds", () => {
      expect(signBridgeHandshake("hs-1", "user_abc")).not.toBe(
        signBridgeHandshake("hs-1", "user_xyz")
      );
    });

    it("throws when MOBILE_BRIDGE_SIGNING_SECRET is not set", () => {
      delete process.env.MOBILE_BRIDGE_SIGNING_SECRET;
      expect(() => signBridgeHandshake("hs-1", "user_abc")).toThrow(
        "MOBILE_BRIDGE_SIGNING_SECRET not configured"
      );
    });
  });

  describe("verifyBridgeHandshake", () => {
    it("returns true for a valid signature", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      expect(verifyBridgeHandshake("hs-1", "user_abc", sig)).toBe(true);
    });

    it("returns false for a tampered signature", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      // Flip a char in the middle — last base64url char of a 32-byte HMAC
      // has only 4 meaningful bits, so tampering it is unreliable.
      const mid = Math.floor(sig.length / 2);
      const ch = sig[mid];
      const tampered =
        sig.slice(0, mid) + (ch === "A" ? "B" : "A") + sig.slice(mid + 1);
      expect(verifyBridgeHandshake("hs-1", "user_abc", tampered)).toBe(false);
    });

    it("returns false when handshakeId does not match", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      expect(verifyBridgeHandshake("hs-OTHER", "user_abc", sig)).toBe(false);
    });

    it("returns false when expectedClerkId does not match", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      expect(verifyBridgeHandshake("hs-1", "user_xyz", sig)).toBe(false);
    });

    it("returns false for an invalid base64url string", () => {
      expect(
        verifyBridgeHandshake("hs-1", "user_abc", "!!!not-base64url!!!")
      ).toBe(false);
    });

    it("returns false when MOBILE_BRIDGE_SIGNING_SECRET is not set", () => {
      const sig = signBridgeHandshake("hs-1", "user_abc");
      delete process.env.MOBILE_BRIDGE_SIGNING_SECRET;
      expect(verifyBridgeHandshake("hs-1", "user_abc", sig)).toBe(false);
    });

    it("accepts a signature from the previous 5-minute window (boundary tolerance)", () => {
      jest.useFakeTimers();
      const WINDOW_SECONDS = 300;
      const startOfWindow =
        Math.floor(Date.now() / 1000 / WINDOW_SECONDS) * WINDOW_SECONDS * 1000;

      // Sign at the start of the current window
      jest.setSystemTime(startOfWindow + 1000);
      const sig = signBridgeHandshake("hs-boundary", "user_abc");

      // Advance to the next window — sig is now from the previous window
      jest.setSystemTime(startOfWindow + WINDOW_SECONDS * 1000 + 1000);

      // Should still be valid (offset -1 tolerance)
      expect(verifyBridgeHandshake("hs-boundary", "user_abc", sig)).toBe(true);
    });

    describe("graceful rotation via MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS", () => {
      const PREVIOUS_SECRET = "previous-secret-32-chars-long-OK!!";

      it("accepts a signature produced by the previous secret", () => {
        // Simulate rotation: previous = old secret, current = new secret.
        // A sig produced under the old secret must still verify.
        process.env.MOBILE_BRIDGE_SIGNING_SECRET = PREVIOUS_SECRET;
        const sigFromOld = signBridgeHandshake("hs-rot", "user_abc");

        process.env.MOBILE_BRIDGE_SIGNING_SECRET = SECRET;
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = PREVIOUS_SECRET;

        expect(verifyBridgeHandshake("hs-rot", "user_abc", sigFromOld)).toBe(
          true
        );
      });

      it("accepts a signature produced by the current secret when previous is also set", () => {
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = PREVIOUS_SECRET;
        const sig = signBridgeHandshake("hs-rot", "user_abc");
        expect(verifyBridgeHandshake("hs-rot", "user_abc", sig)).toBe(true);
      });

      it("rejects an invalid signature even when previous is set", () => {
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = PREVIOUS_SECRET;
        const sig = signBridgeHandshake("hs-rot", "user_abc");
        // Flip a middle char: last base64url char of a 32-byte HMAC has only
        // 4 meaningful bits, so flipping it can be a no-op.
        const mid = Math.floor(sig.length / 2);
        const ch = sig[mid];
        const tampered =
          sig.slice(0, mid) + (ch === "A" ? "B" : "A") + sig.slice(mid + 1);
        expect(verifyBridgeHandshake("hs-rot", "user_abc", tampered)).toBe(
          false
        );
      });

      it("accepts a previous-secret signature from the prior window (rotation × boundary)", () => {
        jest.useFakeTimers();
        const WINDOW_SECONDS = 300;
        const startOfWindow =
          Math.floor(Date.now() / 1000 / WINDOW_SECONDS) *
          WINDOW_SECONDS *
          1000;

        // Sign under the (about-to-be-)previous secret at the end of a window.
        jest.setSystemTime(startOfWindow + 1000);
        process.env.MOBILE_BRIDGE_SIGNING_SECRET = PREVIOUS_SECRET;
        const sigFromOld = signBridgeHandshake("hs-boundary-rot", "user_abc");

        // Rotation happens: new secret in place, old kept as PREVIOUS.
        // Time advances one window, so the sig is from window -1 AND
        // signed under the previous secret — both fallbacks must apply.
        jest.setSystemTime(startOfWindow + WINDOW_SECONDS * 1000 + 1000);
        process.env.MOBILE_BRIDGE_SIGNING_SECRET = SECRET;
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = PREVIOUS_SECRET;

        expect(
          verifyBridgeHandshake("hs-boundary-rot", "user_abc", sigFromOld)
        ).toBe(true);
      });

      it("ignores blank MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS", () => {
        // Whitespace-only previous must not be treated as a usable HMAC key.
        process.env.MOBILE_BRIDGE_SIGNING_SECRET = PREVIOUS_SECRET;
        const sigFromOld = signBridgeHandshake("hs-blank", "user_abc");

        process.env.MOBILE_BRIDGE_SIGNING_SECRET = SECRET;
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = "   ";

        expect(verifyBridgeHandshake("hs-blank", "user_abc", sigFromOld)).toBe(
          false
        );
      });

      it("signBridgeHandshake always uses the current secret, never the previous", () => {
        process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = PREVIOUS_SECRET;
        const sigUnderCurrent = signBridgeHandshake("hs-rot", "user_abc");

        // Swap roles: what was current becomes the only secret. The sig we
        // just produced must verify against it, proving sign() used current.
        delete process.env.MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS;
        expect(
          verifyBridgeHandshake("hs-rot", "user_abc", sigUnderCurrent)
        ).toBe(true);

        // And it must NOT verify against the previous secret alone.
        process.env.MOBILE_BRIDGE_SIGNING_SECRET = PREVIOUS_SECRET;
        expect(
          verifyBridgeHandshake("hs-rot", "user_abc", sigUnderCurrent)
        ).toBe(false);
      });
    });

    it("rejects a signature older than two windows", () => {
      jest.useFakeTimers();
      const WINDOW_SECONDS = 300;
      const startOfWindow =
        Math.floor(Date.now() / 1000 / WINDOW_SECONDS) * WINDOW_SECONDS * 1000;

      // Sign at the start of current window
      jest.setSystemTime(startOfWindow + 1000);
      const sig = signBridgeHandshake("hs-old", "user_abc");

      // Advance two windows forward — sig is now two windows old
      jest.setSystemTime(startOfWindow + 2 * WINDOW_SECONDS * 1000 + 1000);

      expect(verifyBridgeHandshake("hs-old", "user_abc", sig)).toBe(false);
    });
  });
});
