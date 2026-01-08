import axios from "axios";
import { TokenManagerStatus } from "./openFinanceTokenManager";

// Server-only credentials - never exposed to client
// These are checked at runtime rather than module load time

export type RequestConsentTokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  "not-before-policy": number;
  scope: string;
};

export async function requestConsentToken(): Promise<RequestConsentTokenResponse> {
  // Check environment variables at runtime instead of module load time
  const clientId = process.env.CELCOIN_RP_CLIENT_ID;
  const clientSecret = process.env.CELCOIN_RP_CLIENT_SECRET;
  const onboardUrl = process.env.ONBOARD_API_URL;

  // Use more explicit check for undefined, empty string, or string 'undefined'
  if (
    clientId === undefined ||
    clientSecret === undefined ||
    onboardUrl === undefined ||
    clientId === "" ||
    clientSecret === "" ||
    onboardUrl === "" ||
    onboardUrl === "undefined"
  ) {
    throw new Error(
      "Open Finance credentials are not properly configured. Ensure CELCOIN_RP_CLIENT_ID, CELCOIN_RP_CLIENT_SECRET, and ONBOARD_API_URL are set."
    );
  }

  const url = `${onboardUrl}/api/portal/onboard/v2/token`;
  const resp = await axios.post<RequestConsentTokenResponse>(
    url,
    {},
    {
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${clientId}:${clientSecret}`
        ).toString("base64")}`,
      },
    }
  );

  return resp.data;
}

class TokenManager {
  private token: string | null = null;
  private expiresAt: number | null = null;
  private refreshTimeoutId: NodeJS.Timeout | null = null;

  // Retry and error tracking
  private retryCount: number = 0;
  private lastError: string | null = null;
  private isRefreshing: boolean = false;
  private refreshPromise: Promise<void> | null = null;
  private static readonly MAX_RETRIES = 3;

  // Buffer time (in ms) before token expiration to trigger refresh
  private static REFRESH_BUFFER = 60000; // 1 minute

  private async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private calculateRetryDelay(attempt: number): number {
    // Simple exponential backoff: 1s, 2s, 4s
    return Math.min(1000 * Math.pow(2, attempt), 8000);
  }

  private async refreshToken(): Promise<void> {
    if (this.isRefreshing) {
      // Wait for the existing refresh to complete
      if (this.refreshPromise) {
        await this.refreshPromise;
      }
      return;
    }

    this.isRefreshing = true;
    let lastError: Error | null = null;

    // Create a promise that other requests can await
    this.refreshPromise = (async () => {
      try {
        for (let attempt = 0; attempt <= TokenManager.MAX_RETRIES; attempt++) {
          try {
            console.log(
              `[BasicTokenManager] Refreshing token (attempt ${attempt + 1}/${TokenManager.MAX_RETRIES + 1})`
            );

            const response = await requestConsentToken();
            this.setTokenFromResponse(response);
            this.retryCount = 0; // Reset on success
            this.lastError = null;
            console.log(`[BasicTokenManager] ✅ Token refreshed successfully`);
            return;
          } catch (error) {
            lastError = error as Error;
            this.retryCount = attempt + 1;
            this.lastError = lastError.message;

            console.error(
              `[BasicTokenManager] ❌ Token refresh failed (attempt ${attempt + 1}):`,
              error
            );

            // Check if we should retry
            if (attempt < TokenManager.MAX_RETRIES) {
              const delay = this.calculateRetryDelay(attempt);
              console.log(`[BasicTokenManager] ⏳ Retrying in ${delay}ms...`);
              await this.sleep(delay);
            }
          }
        }

        // All retries exhausted
        console.error(
          `[BasicTokenManager] ❌ All token refresh attempts failed`
        );
        this.token = null;
        this.expiresAt = null;

        throw new Error(
          `Failed to refresh basic token after ${TokenManager.MAX_RETRIES + 1} attempts: ${lastError?.message}`
        );
      } finally {
        this.isRefreshing = false;
        this.refreshPromise = null;
      }
    })();

    await this.refreshPromise;
  }

  private setTokenFromResponse(response: RequestConsentTokenResponse): void {
    this.token = response.access_token;
    // Convert expires_in from seconds to milliseconds and subtract buffer time
    const expiresIn = response.expires_in * 1000 - TokenManager.REFRESH_BUFFER;
    this.expiresAt = Date.now() + expiresIn;

    // Schedule token refresh
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
    }
    this.refreshTimeoutId = setTimeout(
      () => this.performBackgroundRefresh(),
      expiresIn
    );
  }

  private async performBackgroundRefresh(): Promise<void> {
    try {
      await this.refreshToken();
    } catch (error) {
      console.error(`[BasicTokenManager] Background refresh failed:`, error);
      // Don't throw here, let the next getToken() call handle it
    }
  }

  public async getToken(): Promise<string> {
    // If we don't have a token or it's expired, get a new one
    if (!this.token || !this.expiresAt || Date.now() >= this.expiresAt) {
      await this.refreshToken();
    }

    if (!this.token) {
      throw new Error(`Failed to obtain valid basic token: ${this.lastError}`);
    }

    return this.token;
  }

  public async forceRefresh(): Promise<void> {
    console.log(`[BasicTokenManager] 🔄 Force refreshing token...`);

    // Clear current token state
    this.token = null;
    this.expiresAt = null;
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
      this.refreshTimeoutId = null;
    }

    // Perform refresh
    await this.refreshToken();
  }

  public getStatus(): TokenManagerStatus {
    const now = Date.now();
    return {
      hasToken: !!this.token,
      expiresAt: this.expiresAt,
      timeUntilExpiry: this.expiresAt ? this.expiresAt - now : null,
      retryCount: this.retryCount,
      lastError: this.lastError,
      isRefreshing: this.isRefreshing,
    };
  }

  // Cleanup method to clear timeout when needed
  public cleanup(): void {
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
      this.refreshTimeoutId = null;
    }
    this.isRefreshing = false;
  }
}

// Export a singleton instance
export const tokenManager = new TokenManager();
