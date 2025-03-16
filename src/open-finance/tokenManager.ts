import axios from "axios";

const user = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_ID;
const pwd = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_SECRET;

export type RequestConsentTokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  "not-before-policy": number;
  scope: string;
};

export async function requestConsentToken(): Promise<RequestConsentTokenResponse> {
  try {
    const resp = await axios.post<RequestConsentTokenResponse>(
      "https://onboard-ui.smartkeys.8429y94d.prd.fsapps.app/api/portal/onboard/v2/token",
      {},
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${user}:${pwd}`).toString(
            "base64"
          )}`,
        },
      }
    );
    console.log("requestConsentToken", { resp });
    return resp.data;
  } catch (error: any) {
    return error;
  }
}

class TokenManager {
  private token: string | null = null;
  private expiresAt: number | null = null;
  private refreshTimeoutId: NodeJS.Timeout | null = null;

  // Buffer time (in ms) before token expiration to trigger refresh
  private static REFRESH_BUFFER = 60000; // 1 minute

  private async refreshToken(): Promise<void> {
    try {
      const response = await requestConsentToken();
      this.setTokenFromResponse(response);
    } catch (error) {
      console.error("Failed to refresh token:", error);
      // Clear invalid token state
      this.token = null;
      this.expiresAt = null;
    }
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
    this.refreshTimeoutId = setTimeout(() => this.refreshToken(), expiresIn);
  }

  public async getToken(): Promise<string> {
    // If we don't have a token or it's expired, get a new one
    if (!this.token || !this.expiresAt || Date.now() >= this.expiresAt) {
      await this.refreshToken();
    }

    if (!this.token) {
      throw new Error("Failed to obtain valid token");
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

// Export a singleton instance
export const tokenManager = new TokenManager();
