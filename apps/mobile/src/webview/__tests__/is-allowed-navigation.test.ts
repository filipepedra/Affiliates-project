import { isAllowedNavigation } from "../is-allowed-navigation";

// pk_test_ key whose base64 segment decodes to "balanced-airedale-40.clerk.accounts.dev$"
const TEST_CLERK_KEY =
  "pk_test_YmFsYW5jZWQtYWlyZWRhbGUtNDAuY2xlcmsuYWNjb3VudHMuZGV2JA";

beforeEach(() => {
  (global as unknown as { __DEV__: boolean }).__DEV__ = false;
  process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY = TEST_CLERK_KEY;
});

describe("isAllowedNavigation", () => {
  describe("allowed origins", () => {
    it("allows production origin", () => {
      expect(
        isAllowedNavigation("https://app.useteller.com.br/dashboard")
      ).toEqual({
        allowed: true,
        reason: "allowed",
      });
    });

    it("allows staging origin", () => {
      expect(
        isAllowedNavigation("https://staging.useteller.com.br/login")
      ).toEqual({
        allowed: true,
        reason: "allowed",
      });
    });

    it("allows production origin with query params", () => {
      expect(
        isAllowedNavigation(
          "https://app.useteller.com.br/analysis?month=2026-04"
        )
      ).toEqual({ allowed: true, reason: "allowed" });
    });
  });

  describe("clerk frontend API origin", () => {
    it("allows Clerk handshake on the configured frontend API domain", () => {
      expect(
        isAllowedNavigation(
          "https://balanced-airedale-40.clerk.accounts.dev/v1/client/handshake?keys=redirect_url"
        )
      ).toEqual({ allowed: true, reason: "allowed" });
    });

    it("blocks a different clerk instance domain", () => {
      expect(
        isAllowedNavigation(
          "https://other-instance.clerk.accounts.dev/v1/client/handshake"
        )
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks Clerk frontend API when the publishable key decodes to a non-host value", () => {
      const prev = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
      process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY =
        "pk_test_YmFsYW5jZWQtYWlyZWRhbGUtNDAuY2xlcmsuYWNjb3VudHMuZGV2L3BhdGgk";
      try {
        expect(
          isAllowedNavigation(
            "https://balanced-airedale-40.clerk.accounts.dev/v1/client/handshake"
          )
        ).toEqual({ allowed: false, reason: "disallowed_origin" });
      } finally {
        process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY = prev;
      }
    });
  });

  describe("disallowed external origins", () => {
    it("blocks external host", () => {
      expect(isAllowedNavigation("https://google.com/search")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });

    it("blocks lookalike subdomain", () => {
      expect(
        isAllowedNavigation("https://app.useteller.com.br.evil.com/")
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks userinfo bypass attempt", () => {
      expect(
        isAllowedNavigation("https://app.useteller.com.br@evil.com/")
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks non-http scheme data:", () => {
      expect(isAllowedNavigation("data:text/html,<h1>x</h1>")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });

    it("blocks non-http scheme javascript:", () => {
      const result = isAllowedNavigation("javascript:alert(1)");
      expect(result.allowed).toBe(false);
    });

    it("blocks top-level about:blank", () => {
      expect(isAllowedNavigation("about:blank")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });

    it("allows about:blank subframes when the main document origin is allowed", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: false,
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: true, reason: "allowed" });
    });

    it("allows uppercase about:blank subframes when the main document origin is allowed", () => {
      expect(
        isAllowedNavigation("ABOUT:BLANK", {
          isTopFrame: false,
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: true, reason: "allowed" });
    });

    it("allows about:blank subframes when the main document is the Clerk frontend API origin", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: false,
          mainDocumentUrl:
            "https://balanced-airedale-40.clerk.accounts.dev/v1/client/handshake",
        })
      ).toEqual({ allowed: true, reason: "allowed" });
    });

    it("blocks top-frame about:blank even when the main document origin is allowed", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: true,
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks about:blank when isTopFrame is missing", () => {
      expect(
        isAllowedNavigation("about:blank", {
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks about:blank subframes when the main document origin is external", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: false,
          mainDocumentUrl: "https://evil.com/mobile-bridge",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks about:blank subframes when the main document is also about:blank", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: false,
          mainDocumentUrl: "about:blank",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("returns invalid_url for about:blank subframes with malformed main document URL", () => {
      expect(
        isAllowedNavigation("about:blank", {
          isTopFrame: false,
          mainDocumentUrl: "not a url!!!",
        })
      ).toEqual({ allowed: false, reason: "invalid_url" });
    });

    it("blocks about:blank variants with fragments", () => {
      expect(
        isAllowedNavigation("about:blank#frame", {
          isTopFrame: false,
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });

    it("blocks about:blank variants with query strings", () => {
      expect(
        isAllowedNavigation("about:blank?x=1", {
          isTopFrame: false,
          mainDocumentUrl:
            "https://app.useteller.com.br/mobile-bridge?handshakeId=abc",
        })
      ).toEqual({ allowed: false, reason: "disallowed_origin" });
    });
  });

  describe("malformed URLs", () => {
    it("returns invalid_url for empty string", () => {
      expect(isAllowedNavigation("")).toEqual({
        allowed: false,
        reason: "invalid_url",
      });
    });

    it("returns invalid_url for garbage input", () => {
      expect(isAllowedNavigation("not a url!!!")).toEqual({
        allowed: false,
        reason: "invalid_url",
      });
    });
  });

  describe("localhost in __DEV__ mode", () => {
    beforeEach(() => {
      (global as unknown as { __DEV__: boolean }).__DEV__ = true;
    });

    it("allows localhost in dev", () => {
      expect(isAllowedNavigation("http://localhost:3000/")).toEqual({
        allowed: true,
        reason: "allowed",
      });
    });

    it("allows 127.0.0.1 in dev", () => {
      expect(isAllowedNavigation("http://127.0.0.1:3000/")).toEqual({
        allowed: true,
        reason: "allowed",
      });
    });

    it("allows *.local in dev", () => {
      expect(isAllowedNavigation("http://my-machine.local:3000/")).toEqual({
        allowed: true,
        reason: "allowed",
      });
    });

    it("allows LAN IP dev server origin in dev", () => {
      const prev = process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT;
      process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT =
        "http://192.168.1.100:3000";
      try {
        expect(
          isAllowedNavigation("http://192.168.1.100:3000/mobile-bridge")
        ).toEqual({ allowed: true, reason: "allowed" });
      } finally {
        if (prev !== undefined) {
          process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT = prev;
        } else {
          delete process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT;
        }
      }
    });

    it("allows about:blank subframes under the configured dev server origin", () => {
      const prev = process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT;
      process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT =
        "http://192.168.1.100:3000";
      try {
        expect(
          isAllowedNavigation("about:blank", {
            isTopFrame: false,
            mainDocumentUrl: "http://192.168.1.100:3000/mobile-bridge",
          })
        ).toEqual({ allowed: true, reason: "allowed" });
      } finally {
        if (prev !== undefined) {
          process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT = prev;
        } else {
          delete process.env.EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT;
        }
      }
    });

    it("blocks localhost.attacker.com in dev", () => {
      expect(isAllowedNavigation("http://localhost.attacker.com/")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });
  });

  describe("localhost blocked when not in __DEV__", () => {
    it("blocks localhost outside dev", () => {
      expect(isAllowedNavigation("http://localhost:3000/")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });

    it("blocks 127.0.0.1 outside dev", () => {
      expect(isAllowedNavigation("http://127.0.0.1:3000/")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
    });
  });
});
