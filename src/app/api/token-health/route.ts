import { NextResponse } from "next/server";
import { TokenHealthMonitor } from "@/open-finance/tokenHealthMonitor";

// GET /api/token-health - Get current token health status
export async function GET() {
  try {
    const healthStatus = TokenHealthMonitor.getHealthStatus();
    const report = TokenHealthMonitor.getHealthReport();
    const needsAttention = TokenHealthMonitor.needsAttention();
    const problematicTokens = TokenHealthMonitor.getProblematicTokens();

    return NextResponse.json({
      status: "success",
      data: {
        healthStatus,
        report,
        needsAttention,
        problematicTokens,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("[token-health] Error getting health status:", error);
    return NextResponse.json(
      {
        status: "error",
        error: "Failed to get token health status",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}

// POST /api/token-health/heal - Force heal problematic tokens
export async function POST() {
  try {
    console.log("[token-health] Manual token healing requested");

    const beforeStatus = TokenHealthMonitor.getHealthStatus();

    await TokenHealthMonitor.healProblematicTokens();

    const afterStatus = TokenHealthMonitor.getHealthStatus();

    return NextResponse.json({
      status: "success",
      data: {
        message: "Token healing completed",
        before: beforeStatus.summary,
        after: afterStatus.summary,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("[token-health] Error healing tokens:", error);
    return NextResponse.json(
      {
        status: "error",
        error: "Failed to heal tokens",
        details: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
