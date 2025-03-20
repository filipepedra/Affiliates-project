import { requestOpenFinanceToken } from "./openFinanceTokenManager";

describe("requestOpenFinanceToken Integration", () => {
  it("should successfully request a token from the real API", async () => {
    // Test with a real scope
    const result = await requestOpenFinanceToken(
      "8qQ8pWunDIhuo0CFHkyXpJupTiBoB-q_tJJEWjO6Qys",
    );

    // Verify the response structure
    expect(result).toHaveProperty("access_token");
    expect(result).toHaveProperty("expires_in");
    expect(result).toHaveProperty("refresh_expires_in");
    expect(result).toHaveProperty("token_type");
    expect(result).toHaveProperty("not-before-policy");
    expect(result).toHaveProperty("links");
    expect(result).toHaveProperty("meta");

    // Verify specific values
    expect(result.token_type).toBe("Bearer");
    expect(typeof result.access_token).toBe("string");
    expect(result.access_token.length).toBeGreaterThan(0);
    expect(typeof result.expires_in).toBe("number");
    expect(result.expires_in).toBeGreaterThan(0);
  }, 10000); // Increased timeout for API call
});
