import { tokenManager } from "./tokenManager";
import { openFinanceTokenManager } from "./openFinanceTokenManager";

export interface TokenHealthStatus {
  tokenManager: {
    hasToken: boolean;
    expiresAt: number | null;
    timeUntilExpiry: number | null;
    retryCount: number;
  };
  openFinanceTokenManagers: Array<{
    consentScope: string;
    hasToken: boolean;
    expiresAt: number | null;
    timeUntilExpiry: number | null;
    retryCount: number;
  }>;
  summary: {
    totalManagers: number;
    healthyManagers: number;
    expiringSoon: number;
    failedManagers: number;
  };
}

export class TokenHealthMonitor {
  private static EXPIRY_WARNING_THRESHOLD = 5 * 60 * 1000; // 5 minutes

  /**
   * Get comprehensive health status of all token managers
   */
  public static getHealthStatus(): TokenHealthStatus {
    const basicTokenStatus = tokenManager.getStatus();
    const openFinanceStatuses = openFinanceTokenManager.getAllStatus();

    const healthyManagers = openFinanceStatuses.filter(
      status =>
        status.hasToken &&
        status.timeUntilExpiry &&
        status.timeUntilExpiry > this.EXPIRY_WARNING_THRESHOLD
    ).length;

    const expiringSoon = openFinanceStatuses.filter(
      status =>
        status.hasToken &&
        status.timeUntilExpiry &&
        status.timeUntilExpiry <= this.EXPIRY_WARNING_THRESHOLD &&
        status.timeUntilExpiry > 0
    ).length;

    const failedManagers = openFinanceStatuses.filter(
      status => !status.hasToken || status.retryCount > 0
    ).length;

    return {
      tokenManager: basicTokenStatus,
      openFinanceTokenManagers: openFinanceStatuses.map(status => ({
        consentScope: status.consentScope || "",
        hasToken: status.hasToken,
        expiresAt: status.expiresAt,
        timeUntilExpiry: status.timeUntilExpiry,
        retryCount: status.retryCount,
      })),
      summary: {
        totalManagers: openFinanceStatuses.length,
        healthyManagers,
        expiringSoon,
        failedManagers,
      },
    };
  }

  /**
   * Get a human-readable health report
   */
  public static getHealthReport(): string {
    const status = this.getHealthStatus();
    const lines: string[] = [];

    lines.push("🔒 Token Health Report");
    lines.push("=".repeat(50));

    // Basic token manager
    lines.push(`\n📋 Basic Token Manager:`);
    lines.push(
      `  Status: ${status.tokenManager.hasToken ? "✅ Active" : "❌ No Token"}`
    );
    if (status.tokenManager.timeUntilExpiry) {
      const minutes = Math.floor(
        status.tokenManager.timeUntilExpiry / 1000 / 60
      );
      lines.push(`  Expires in: ${minutes} minutes`);
    }
    if (status.tokenManager.retryCount > 0) {
      lines.push(`  ⚠️ Retry Count: ${status.tokenManager.retryCount}`);
    }

    // Open Finance token managers
    lines.push(
      `\n🏦 Open Finance Token Managers (${status.openFinanceTokenManagers.length}):`
    );

    if (status.openFinanceTokenManagers.length === 0) {
      lines.push(`  No active consent-specific token managers`);
    } else {
      status.openFinanceTokenManagers.forEach(manager => {
        const statusIcon = manager.hasToken ? "✅" : "❌";
        const retryWarning =
          manager.retryCount > 0 ? ` ⚠️ (${manager.retryCount} retries)` : "";

        lines.push(`  ${statusIcon} ${manager.consentScope}${retryWarning}`);

        if (manager.timeUntilExpiry) {
          const minutes = Math.floor(manager.timeUntilExpiry / 1000 / 60);
          if (minutes <= 5) {
            lines.push(`    ⏰ Expires in ${minutes} minutes`);
          }
        }
      });
    }

    // Summary
    lines.push(`\n📊 Summary:`);
    lines.push(`  Total Managers: ${status.summary.totalManagers}`);
    lines.push(`  Healthy: ${status.summary.healthyManagers} ✅`);
    lines.push(`  Expiring Soon: ${status.summary.expiringSoon} ⏰`);
    lines.push(`  Failed: ${status.summary.failedManagers} ❌`);

    return lines.join("\n");
  }

  /**
   * Log health status to console
   */
  public static logHealthStatus(): void {
    console.log(this.getHealthReport());
  }

  /**
   * Check if any tokens need attention
   */
  public static needsAttention(): boolean {
    const status = this.getHealthStatus();
    return (
      !status.tokenManager.hasToken ||
      status.summary.failedManagers > 0 ||
      status.summary.expiringSoon > 0
    );
  }

  /**
   * Get tokens that are expiring soon or have failed
   */
  public static getProblematicTokens(): {
    expiringSoon: string[];
    failed: string[];
    noToken: string[];
  } {
    const status = this.getHealthStatus();

    const expiringSoon: string[] = [];
    const failed: string[] = [];
    const noToken: string[] = [];

    // Check basic token manager
    if (!status.tokenManager.hasToken) {
      noToken.push("basic-token-manager");
    } else if (status.tokenManager.retryCount > 0) {
      failed.push("basic-token-manager");
    }

    // Check open finance token managers
    status.openFinanceTokenManagers.forEach(manager => {
      if (!manager.hasToken) {
        noToken.push(manager.consentScope);
      } else if (manager.retryCount > 0) {
        failed.push(manager.consentScope);
      } else if (
        manager.timeUntilExpiry &&
        manager.timeUntilExpiry <= this.EXPIRY_WARNING_THRESHOLD &&
        manager.timeUntilExpiry > 0
      ) {
        expiringSoon.push(manager.consentScope);
      }
    });

    return { expiringSoon, failed, noToken };
  }

  /**
   * Force refresh all problematic tokens
   */
  public static async healProblematicTokens(): Promise<void> {
    const problematic = this.getProblematicTokens();
    const promises: Promise<void>[] = [];

    // Refresh basic token manager if needed
    if (
      problematic.noToken.includes("basic-token-manager") ||
      problematic.failed.includes("basic-token-manager")
    ) {
      console.log("🔄 Healing basic token manager...");
      promises.push(
        tokenManager.forceRefresh().catch(error => {
          console.error("❌ Failed to heal basic token manager:", error);
        })
      );
    }

    // Refresh problematic open finance tokens
    const problematicScopes = [
      ...problematic.noToken.filter(scope => scope !== "basic-token-manager"),
      ...problematic.failed.filter(scope => scope !== "basic-token-manager"),
      ...problematic.expiringSoon,
    ];

    if (problematicScopes.length > 0) {
      console.log(
        `🔄 Healing ${problematicScopes.length} Open Finance token managers...`
      );

      for (const scope of problematicScopes) {
        promises.push(
          openFinanceTokenManager
            .getInstance(scope)
            .forceRefresh()
            .catch(error => {
              console.error(
                `❌ Failed to heal token manager for scope ${scope}:`,
                error
              );
            })
        );
      }
    }

    if (promises.length > 0) {
      await Promise.all(promises);
      console.log("✅ Token healing completed");
    } else {
      console.log("✅ No tokens need healing");
    }
  }

  /**
   * Start periodic health monitoring
   */
  public static startMonitoring(intervalMinutes: number = 5): NodeJS.Timeout {
    console.log(
      `🔍 Starting token health monitoring (every ${intervalMinutes} minutes)`
    );

    return setInterval(
      () => {
        if (this.needsAttention()) {
          console.log("⚠️ Token health issues detected:");
          this.logHealthStatus();

          // Optionally auto-heal (uncomment if desired)
          // this.healProblematicTokens().catch(error => {
          //   console.error('Auto-healing failed:', error);
          // });
        }
      },
      intervalMinutes * 60 * 1000
    );
  }

  /**
   * Stop monitoring
   */
  public static stopMonitoring(intervalId: NodeJS.Timeout): void {
    clearInterval(intervalId);
    console.log("🛑 Token health monitoring stopped");
  }
}

// Export convenience functions
export const {
  getHealthStatus,
  getHealthReport,
  logHealthStatus,
  needsAttention,
  getProblematicTokens,
  healProblematicTokens,
  startMonitoring,
  stopMonitoring,
} = TokenHealthMonitor;
