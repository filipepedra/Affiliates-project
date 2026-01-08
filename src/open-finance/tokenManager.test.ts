import axios from "axios";

// Mock axios
jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("TokenManager", () => {
  const mockClientId = "test-client-id";
  const mockClientSecret = "test-client-secret";
  const mockOnboardUrl = "https://test.onboard.url";

  // Store original environment variables to restore them
  const originalEnv = {
    CELCOIN_RP_CLIENT_ID: process.env.CELCOIN_RP_CLIENT_ID,
    CELCOIN_RP_CLIENT_SECRET: process.env.CELCOIN_RP_CLIENT_SECRET,
    ONBOARD_API_URL: process.env.ONBOARD_API_URL,
  };

  // Clean up environment after tests
  afterEach(() => {
    // Clean up
    delete process.env.CELCOIN_RP_CLIENT_ID;
    delete process.env.CELCOIN_RP_CLIENT_SECRET;
    delete process.env.ONBOARD_API_URL;

    // Restore original values
    process.env.CELCOIN_RP_CLIENT_ID = originalEnv.CELCOIN_RP_CLIENT_ID;
    process.env.CELCOIN_RP_CLIENT_SECRET = originalEnv.CELCOIN_RP_CLIENT_SECRET;
    process.env.ONBOARD_API_URL = originalEnv.ONBOARD_API_URL;

    // Clear mock calls
    mockedAxios.post.mockReset();

    // Clear module cache
    jest.resetModules();
  });

  describe("requestConsentToken", () => {
    it("should use ONBOARD_API_URL environment variable when present", async () => {
      // Set environment variables before importing
      process.env.CELCOIN_RP_CLIENT_ID = mockClientId;
      process.env.CELCOIN_RP_CLIENT_SECRET = mockClientSecret;
      process.env.ONBOARD_API_URL = mockOnboardUrl;

      // Import the module after setting environment variables
      const { requestConsentToken } = await import("./tokenManager");

      // Mock successful response
      const mockResponse = {
        access_token: "test-token",
        expires_in: 3600,
        refresh_expires_in: 7200,
        token_type: "Bearer",
        "not-before-policy": 0,
        scope: "consents",
      };
      mockedAxios.post.mockResolvedValueOnce({ data: mockResponse });

      // Call the function
      await requestConsentToken();

      // Verify the URL was constructed correctly
      expect(mockedAxios.post).toHaveBeenCalledWith(
        `${mockOnboardUrl}/api/portal/onboard/v2/token`,
        {},
        expect.any(Object)
      );
    });

    it("should throw error when ONBOARD_API_URL environment variable is not present", async () => {
      // Set only the client variables but not ONBOARD_API_URL
      process.env.CELCOIN_RP_CLIENT_ID = mockClientId;
      process.env.CELCOIN_RP_CLIENT_SECRET = mockClientSecret;
      // Intentionally not setting ONBOARD_API_URL
      delete process.env.ONBOARD_API_URL;

      // Import the module after setting environment variables
      const { requestConsentToken } = await import("./tokenManager");

      // Try to call the function and expect it to throw
      await expect(requestConsentToken()).rejects.toThrow(
        "Open Finance credentials are not properly configured. Ensure CELCOIN_RP_CLIENT_ID, CELCOIN_RP_CLIENT_SECRET, and ONBOARD_API_URL are set."
      );

      // Verify no API call was made
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });
  });
});
