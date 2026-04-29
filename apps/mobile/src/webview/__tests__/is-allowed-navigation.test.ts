import { isAllowedNavigation } from "../is-allowed-navigation";

beforeEach(() => {
  (global as unknown as { __DEV__: boolean }).__DEV__ = false;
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

    it("blocks about:blank", () => {
      expect(isAllowedNavigation("about:blank")).toEqual({
        allowed: false,
        reason: "disallowed_origin",
      });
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
