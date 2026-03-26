import type { AxiosError } from "axios";
import { parsePositiveIntEnv } from "@/lib/env-utils";
import { OpenFinanceTokenResponse, requestOpenFinanceToken } from "./helper";

const DEFAULT_TOKEN_MANAGER_TTL_MS = 60 * 60 * 1000;
const MAX_TOKEN_MANAGER_TTL_MS = 24 * 60 * 60 * 1000;

export interface TokenManagerStatus {
  hasToken: boolean;
  expiresAt: number | null;
  timeUntilExpiry: number | null;
  retryCount: number;
  lastError: string | null;
  isRefreshing: boolean;
  consentScope?: string;
}

class OpenFinanceTokenManager {
  private token: string | null = null;
  private expiresAt: number | null = null;
  private refreshTimeoutId: NodeJS.Timeout | null = null;
  private readonly consentScope: string;
  private lastUsedAt: number = Date.now();

  // Request management
  private isRefreshing: boolean = false;
  private refreshPromise: Promise<void> | null = null;

  // Retry and error tracking
  private retryCount: number = 0;
  private lastError: string | null = null;
  private static readonly MAX_RETRIES = 3;
  private static readonly INITIAL_RETRY_DELAY = 1_000; // 1 second
  private static readonly MAX_RETRY_DELAY = 30_000; // 30 seconds

  // Buffer time (in ms) before token expiration to trigger refresh
  private static REFRESH_BUFFER = 60_000; // 1 minute

  constructor(consentScope: string) {
    this.consentScope = consentScope;
  }

  private calculateRetryDelay(attempt: number): number {
    // Exponential backoff with jitter
    const baseDelay = Math.min(
      OpenFinanceTokenManager.INITIAL_RETRY_DELAY * Math.pow(2, attempt),
      OpenFinanceTokenManager.MAX_RETRY_DELAY
    );
    // Add jitter (±25%)
    const jitter = baseDelay * 0.25 * (Math.random() - 0.5);
    return Math.floor(baseDelay + jitter);
  }

  private async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async refreshAccessToken(
    options: { backgroundRefresh?: boolean } = {}
  ): Promise<void> {
    let lastError: AxiosError | null = null;

    for (
      let attempt = 1;
      attempt <= OpenFinanceTokenManager.MAX_RETRIES;
      attempt++
    ) {
      try {
        console.log(
          `[TokenManager:${this.consentScope}] Refreshing token (attempt ${attempt}/${OpenFinanceTokenManager.MAX_RETRIES})`
        );

        const response = await requestOpenFinanceToken(this.consentScope);
        this.setTokenFromResponse(response);
        this.retryCount = 0; // Reset on success
        this.lastError = null;
        console.log(
          `[TokenManager:${this.consentScope}] ✅ Token refreshed successfully`
        );
        return;
      } catch (error) {
        lastError = error as AxiosError;
        this.retryCount = attempt + 1;
        this.lastError = lastError.message;

        console.error(
          `[TokenManager:${this.consentScope}] ❌ Token refresh failed ${options.backgroundRefresh ? "in background " : ""}(attempt ${attempt + 1}):`,
          `HTTP status: ${lastError?.status}, message: ${lastError?.message}`
        );

        // Check if we should retry
        if (attempt < OpenFinanceTokenManager.MAX_RETRIES) {
          const delay = this.calculateRetryDelay(attempt);
          console.log(
            `[TokenManager:${this.consentScope}] ⏳ Retrying in ${delay}ms...`
          );
          await this.sleep(delay);
        }
      }
    }

    // All retries exhausted
    console.error(
      `[TokenManager:${this.consentScope}] ❌ All token refresh attempts failed`
    );
    this.token = null;
    this.expiresAt = null;

    throw new Error(
      `Failed to refresh OpenFinance token after ${OpenFinanceTokenManager.MAX_RETRIES + 1} attempts: ${lastError?.message}`
    );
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
      () => this.performRefresh({ backgroundRefresh: true }),
      expiresIn
    );
  }

  private async performRefresh(
    options: { backgroundRefresh?: boolean } = {}
  ): Promise<void> {
    if (this.isRefreshing) {
      // Wait for existing refresh to complete
      if (this.refreshPromise) {
        await this.refreshPromise;
      }
      return;
    }

    this.isRefreshing = true;
    this.refreshPromise = this.refreshAccessToken(options).finally(() => {
      this.isRefreshing = false;
      this.refreshPromise = null;
    });

    await this.refreshPromise;
  }

  public async getToken(): Promise<string> {
    this.lastUsedAt = Date.now();
    const tokenExpired = this.expiresAt && Date.now() >= this.expiresAt;

    // If a refresh is already in progress, queue this request
    if (this.isRefreshing && tokenExpired) {
      await this.refreshPromise;
    }

    // If we have a valid token, return it immediately
    if (this.token && !tokenExpired) {
      return this.token;
    }

    // Perform refresh
    await this.performRefresh();

    if (!this.token) {
      throw new Error(
        `Failed to obtain valid OpenFinance token: ${this.lastError}`
      );
    }

    return this.token;
  }

  public async forceRefresh(): Promise<void> {
    console.log(
      `[TokenManager:${this.consentScope}] 🔄 Force refreshing token...`
    );

    // Clear current token state
    this.token = null;
    this.expiresAt = null;
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
      this.refreshTimeoutId = null;
    }

    // Perform refresh
    await this.performRefresh();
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
      consentScope: this.consentScope,
    };
  }

  public getLastUsedAt(): number {
    return this.lastUsedAt;
  }

  // Cleanup method to clear timeout when needed
  public cleanup(): void {
    if (this.refreshTimeoutId) {
      clearTimeout(this.refreshTimeoutId);
      this.refreshTimeoutId = null;
    }

    // Cancel any pending refresh
    this.isRefreshing = false;
    this.refreshPromise = null;
  }
}

// Create a factory to manage token manager instances
class OpenFinanceTokenManagerFactory {
  private static instances: Map<string, OpenFinanceTokenManager> = new Map();
  private static getTtlMs(): number {
    const ttlMs = parsePositiveIntEnv(
      process.env.OPEN_FINANCE_TOKEN_MANAGER_TTL_MS,
      DEFAULT_TOKEN_MANAGER_TTL_MS
    );

    if (ttlMs > MAX_TOKEN_MANAGER_TTL_MS) {
      console.warn(
        `[TokenManagerFactory] OPEN_FINANCE_TOKEN_MANAGER_TTL_MS (${ttlMs}) exceeds max (${MAX_TOKEN_MANAGER_TTL_MS}); clamping.`
      );
      return MAX_TOKEN_MANAGER_TTL_MS;
    }

    return ttlMs;
  }

  private static evictExpired(): void {
    const now = Date.now();
    const ttlMs = this.getTtlMs();

    this.instances.forEach((instance, consentScope) => {
      if (now - instance.getLastUsedAt() > ttlMs) {
        instance.cleanup();
        this.instances.delete(consentScope);
      }
    });
  }

  public static getInstance(consentScope: string): OpenFinanceTokenManager {
    this.evictExpired();
    if (!this.instances.has(consentScope)) {
      this.instances.set(
        consentScope,
        new OpenFinanceTokenManager(consentScope)
      );
    }
    return this.instances.get(consentScope)!;
  }

  public static getAllStatus(): TokenManagerStatus[] {
    this.evictExpired();
    return Array.from(this.instances.values()).map(instance =>
      instance.getStatus()
    );
  }

  public static cleanup(consentScope: string): void {
    const instance = this.instances.get(consentScope);
    if (instance) {
      instance.cleanup();
      this.instances.delete(consentScope);
    }
  }

  public static cleanupAll(): void {
    Array.from(this.instances.values()).forEach(instance => {
      instance.cleanup();
    });
    this.instances.clear();
  }

  public static getHealthyScopesCount(): number {
    return Array.from(this.instances.values()).filter(instance => {
      const status = instance.getStatus();
      return status.hasToken && !status.isRefreshing && status.retryCount === 0;
    }).length;
  }

  public static getTotalScopesCount(): number {
    return this.instances.size;
  }
}

// Export the factory instead of a singleton instance
export { OpenFinanceTokenManagerFactory as openFinanceTokenManager };
