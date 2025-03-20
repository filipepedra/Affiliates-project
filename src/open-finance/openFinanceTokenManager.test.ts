import { openFinanceTokenManager } from "./openFinanceTokenManager";
import axios from "axios";

// Mock axios
jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("OpenFinanceTokenManager", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    openFinanceTokenManager.cleanupAll();
  });

  it("should handle multiple consent scopes independently", async () => {
    // Mock responses for different scopes
    const mockResponses = {
      scope1: {
        data: {
          access_token: "token1",
          expires_in: 3600,
          refresh_expires_in: 7200,
          token_type: "Bearer",
          "not-before-policy": 0,
          links: { self: "link1" },
          meta: { requestDateTime: "2024-01-01T00:00:00Z" },
        },
      },
      scope2: {
        data: {
          access_token: "token2",
          expires_in: 3600,
          refresh_expires_in: 7200,
          token_type: "Bearer",
          "not-before-policy": 0,
          links: { self: "link2" },
          meta: { requestDateTime: "2024-01-01T00:00:00Z" },
        },
      },
    };

    // Setup mock implementation
    mockedAxios.post.mockImplementation((url, data) => {
      const scope = (data as { scope: string }).scope.split(":")[1];
      return Promise.resolve(
        mockResponses[scope as keyof typeof mockResponses],
      );
    });

    // Get instances for different scopes
    const manager1 = openFinanceTokenManager.getInstance("scope1");
    const manager2 = openFinanceTokenManager.getInstance("scope2");

    // Get tokens
    const token1 = await manager1.getToken();
    const token2 = await manager2.getToken();

    // Verify tokens are different
    expect(token1).toBe("token1");
    expect(token2).toBe("token2");

    // Verify axios was called with correct scopes
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ scope: "consent:scope1" }),
      expect.any(Object),
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ scope: "consent:scope2" }),
      expect.any(Object),
    );
  });

  it("should reuse the same instance for the same scope", async () => {
    // Mock response
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        access_token: "token1",
        expires_in: 3600,
        refresh_expires_in: 7200,
        token_type: "Bearer",
        "not-before-policy": 0,
        links: { self: "link1" },
        meta: { requestDateTime: "2024-01-01T00:00:00Z" },
      },
    });

    // Get the same scope twice
    const manager1 = openFinanceTokenManager.getInstance("scope1");
    const manager2 = openFinanceTokenManager.getInstance("scope1");

    // Get tokens
    const token1 = await manager1.getToken();
    const token2 = await manager2.getToken();

    // Verify tokens are the same
    expect(token1).toBe("token1");
    expect(token2).toBe("token1");

    // Verify axios was called only once
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
  });

  it("should cleanup resources properly", async () => {
    // Mock response
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        access_token: "token1",
        expires_in: 3600,
        refresh_expires_in: 7200,
        token_type: "Bearer",
        "not-before-policy": 0,
        links: { self: "link1" },
        meta: { requestDateTime: "2024-01-01T00:00:00Z" },
      },
    });

    // Get instance and token
    const manager = openFinanceTokenManager.getInstance("scope1");
    await manager.getToken();

    // Cleanup specific scope
    openFinanceTokenManager.cleanup("scope1");

    // Get new instance for same scope
    const newManager = openFinanceTokenManager.getInstance("scope1");
    const newToken = await newManager.getToken();

    // Verify new token was requested
    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    expect(newToken).toBe("token1");
  });
});
