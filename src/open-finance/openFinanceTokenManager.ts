import axios from "axios";
import queryString from "query-string";

const baseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL;
const clientId = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_ID;
const clientSecret = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_SECRET;

export type OpenFinanceTokenResponse = {
  upgraded: boolean;
  access_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  "not-before-policy": number;
  links: {
    self: string;
  };
  meta: {
    requestDateTime: string;
  };
};

export async function requestOpenFinanceToken(
  consentScope: string,
): Promise<OpenFinanceTokenResponse> {
  if (!clientId || !clientSecret) {
    throw new Error("OpenFinance client credentials are not configured");
  }

  const params = queryString.stringify({
    client_id: clientId,
    client_secret: clientSecret,
    scope: `consent:${consentScope}`,
  });

  const resp = await axios.post<OpenFinanceTokenResponse>(
    `${baseURL}/api/open-keys/token`,
    params,
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    },
  );
  return resp.data;
}

class OpenFinanceTokenManager {
  private token: string | null = null;
  private refreshToken: string | null = null;
  private expiresAt: number | null = null;
  private refreshTimeoutId: NodeJS.Timeout | null = null;
  private readonly consentScope: string;

  // Buffer time (in ms) before token expiration to trigger refresh
  private static REFRESH_BUFFER = 60000; // 1 minute

  constructor(consentScope: string) {
    this.consentScope = consentScope;
  }

  private async refreshAccessToken(): Promise<void> {
    try {
      const response = await requestOpenFinanceToken(this.consentScope);
      this.setTokenFromResponse(response);
    } catch (error) {
      console.error("Failed to refresh OpenFinance token:", error);
      // Clear invalid token state
      this.token = null;
      this.refreshToken = null;
      this.expiresAt = null;
    }
  }

  private setTokenFromResponse(response: OpenFinanceTokenResponse): void {
    this.token = response.access_token;
    // Convert expires_in from seconds to milliseconds and subtract buffer time
    const expiresIn =
      response.expires_in * 1000 - OpenFinanceTokenManager.REFRESH_BUFFER;
    this.expiresAt = Date.now() + expiresIn;

    // Schedule token refresh
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
    }
    this.refreshTimeoutId = setTimeout(
      () => this.refreshAccessToken(),
      expiresIn,
    );
  }

  public async getToken(): Promise<string> {
    // If we don't have a token or it's expired, get a new one
    if (!this.token || !this.expiresAt || Date.now() >= this.expiresAt) {
      await this.refreshAccessToken();
    }

    if (!this.token) {
      throw new Error("Failed to obtain valid OpenFinance token");
    }

    return this.token;
  }

  // Cleanup method to clear timeout when needed
  public cleanup(): void {
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
      this.refreshTimeoutId = null;
    }
  }
}

// Create a factory to manage token manager instances
class OpenFinanceTokenManagerFactory {
  private static instances: Map<string, OpenFinanceTokenManager> = new Map();

  public static getInstance(consentScope: string): OpenFinanceTokenManager {
    if (!this.instances.has(consentScope)) {
      this.instances.set(
        consentScope,
        new OpenFinanceTokenManager(consentScope),
      );
    }
    return this.instances.get(consentScope)!;
  }

  public static cleanup(consentScope: string): void {
    const instance = this.instances.get(consentScope);
    if (instance) {
      instance.cleanup();
      this.instances.delete(consentScope);
    }
  }

  public static cleanupAll(): void {
    Array.from(this.instances.values()).forEach((instance) => {
      instance.cleanup();
    });
    this.instances.clear();
  }
}

// Export the factory instead of a singleton instance
export { OpenFinanceTokenManagerFactory as openFinanceTokenManager };
