import {
  attemptEmailCodeReverification,
  prepareEmailCodeReverification,
  startEmailCodeReverification,
} from "./clerk-reverification";

describe("clerk-reverification wrapper", () => {
  describe("startEmailCodeReverification", () => {
    it("returns the email_code factor whose emailAddressId matches the preferred id", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: [
            { strategy: "email_code", emailAddressId: "idn_secondary" },
            { strategy: "email_code", emailAddressId: "idn_primary" },
            { strategy: "phone_code", phoneNumberId: "idn_phone" },
          ],
        }),
      };

      const result = await startEmailCodeReverification(session, "idn_primary");

      expect(result).toEqual({ emailAddressId: "idn_primary" });
      expect(session.__experimental_startVerification).toHaveBeenCalledWith({
        level: "firstFactor",
      });
    });

    it("falls back to the first email_code factor when no preference is supplied", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: [
            { strategy: "phone_code", phoneNumberId: "idn_phone" },
            { strategy: "email_code", emailAddressId: "idn_first" },
            { strategy: "email_code", emailAddressId: "idn_second" },
          ],
        }),
      };

      const result = await startEmailCodeReverification(session, null);

      expect(result).toEqual({ emailAddressId: "idn_first" });
    });

    it("throws when a preferred id is supplied but Clerk does not return a matching factor", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: [
            { strategy: "email_code", emailAddressId: "idn_other" },
          ],
        }),
      };

      await expect(
        startEmailCodeReverification(session, "idn_primary")
      ).rejects.toThrow(/Preferred email_code factor not found/);
    });

    it("throws when no email_code factor is available", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: [
            { strategy: "phone_code", phoneNumberId: "idn_phone" },
          ],
        }),
      };

      await expect(
        startEmailCodeReverification(session, undefined)
      ).rejects.toThrow(/No email_code factor available/);
    });

    it("treats a null supportedFirstFactors as an empty list", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: null,
        }),
      };

      await expect(
        startEmailCodeReverification(session, undefined)
      ).rejects.toThrow(/No email_code factor available/);
    });

    it("ignores email_code factors that are missing emailAddressId", async () => {
      const session = {
        __experimental_startVerification: jest.fn().mockResolvedValue({
          supportedFirstFactors: [
            { strategy: "email_code" }, // missing emailAddressId
            { strategy: "email_code", emailAddressId: "idn_valid" },
          ],
        }),
      };

      const result = await startEmailCodeReverification(session, undefined);

      expect(result).toEqual({ emailAddressId: "idn_valid" });
    });

    it("throws a descriptive error when the experimental API is missing", async () => {
      const session = { somethingElse: () => undefined };

      await expect(
        startEmailCodeReverification(session, undefined)
      ).rejects.toThrow(/__experimental_startVerification/);
    });
  });

  describe("prepareEmailCodeReverification", () => {
    it("forwards the emailAddressId to the experimental prepare call", async () => {
      const prepare = jest.fn().mockResolvedValue(undefined);
      const session = {
        __experimental_prepareFirstFactorVerification: prepare,
      };

      await prepareEmailCodeReverification(session, "idn_target");

      expect(prepare).toHaveBeenCalledWith({
        strategy: "email_code",
        emailAddressId: "idn_target",
      });
    });

    it("throws a descriptive error when the experimental prepare API is missing", async () => {
      const session = {};

      await expect(
        prepareEmailCodeReverification(session, "idn_target")
      ).rejects.toThrow(/__experimental_prepareFirstFactorVerification/);
    });
  });

  describe("attemptEmailCodeReverification", () => {
    it("returns complete=true when Clerk returns status complete", async () => {
      const session = {
        __experimental_attemptFirstFactorVerification: jest
          .fn()
          .mockResolvedValue({ status: "complete" }),
      };

      const result = await attemptEmailCodeReverification(session, "123456");

      expect(result).toEqual({ complete: true });
    });

    it("returns complete=false when Clerk returns a non-complete status", async () => {
      const session = {
        __experimental_attemptFirstFactorVerification: jest
          .fn()
          .mockResolvedValue({ status: "needs_first_factor" }),
      };

      const result = await attemptEmailCodeReverification(session, "000000");

      expect(result).toEqual({ complete: false });
    });

    it("throws a descriptive error when the experimental attempt API is missing", async () => {
      const session = {};

      await expect(
        attemptEmailCodeReverification(session, "123456")
      ).rejects.toThrow(/__experimental_attemptFirstFactorVerification/);
    });
  });
});
