import { sanitizeInternalRedirectPath } from "@/lib/safe-redirect";

describe("sanitizeInternalRedirectPath", () => {
  const fallback = "/welcome";

  it("returns the value when it is a relative same-origin path", () => {
    expect(sanitizeInternalRedirectPath("/foo", fallback)).toBe("/foo");
    expect(sanitizeInternalRedirectPath("/foo/bar?x=1", fallback)).toBe(
      "/foo/bar?x=1"
    );
  });

  it("returns fallback for null, undefined, or empty values", () => {
    expect(sanitizeInternalRedirectPath(null, fallback)).toBe(fallback);
    expect(sanitizeInternalRedirectPath(undefined, fallback)).toBe(fallback);
    expect(sanitizeInternalRedirectPath("", fallback)).toBe(fallback);
  });

  it("returns fallback for protocol-relative URLs", () => {
    expect(sanitizeInternalRedirectPath("//evil.example", fallback)).toBe(
      fallback
    );
    expect(
      sanitizeInternalRedirectPath("//evil.example/path", fallback)
    ).toBe(fallback);
  });

  it("returns fallback for backslash protocol-relative variants", () => {
    expect(sanitizeInternalRedirectPath("/\\evil.example", fallback)).toBe(
      fallback
    );
  });

  it("returns fallback for inputs containing ASCII control characters", () => {
    expect(sanitizeInternalRedirectPath("/\tfoo", fallback)).toBe(fallback);
    expect(sanitizeInternalRedirectPath("/\r\n//evil.example", fallback)).toBe(
      fallback
    );
    expect(sanitizeInternalRedirectPath("/\x00//evil.example", fallback)).toBe(
      fallback
    );
    expect(sanitizeInternalRedirectPath("/foo\t/bar", fallback)).toBe(fallback);
  });

  it("returns fallback for absolute URLs with a scheme", () => {
    expect(
      sanitizeInternalRedirectPath("https://evil.example", fallback)
    ).toBe(fallback);
    expect(
      sanitizeInternalRedirectPath("javascript:alert(1)", fallback)
    ).toBe(fallback);
    expect(sanitizeInternalRedirectPath("data:text/html,x", fallback)).toBe(
      fallback
    );
  });

  it("returns fallback for relative paths without a leading slash", () => {
    expect(sanitizeInternalRedirectPath("welcome", fallback)).toBe(fallback);
    expect(sanitizeInternalRedirectPath("./welcome", fallback)).toBe(fallback);
    expect(sanitizeInternalRedirectPath("../welcome", fallback)).toBe(fallback);
  });
});
