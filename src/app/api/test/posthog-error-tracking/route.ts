import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { capturePostHogException } from "@/lib/posthog";
import { captureServerException } from "@/lib/telemetry/server-exception";

export const dynamic = "force-dynamic";

function isVerificationRouteEnabled() {
  return (
    process.env.VERCEL_ENV !== "production" &&
    process.env.POSTHOG_VERIFICATION_ENABLED === "true"
  );
}

export async function GET(request: NextRequest) {
  if (!isVerificationRouteEnabled()) {
    return NextResponse.json(
      { success: false, error: "Not found" },
      { status: 404 }
    );
  }

  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json(
      { success: false, error: "Usuário não autenticado" },
      { status: 401 }
    );
  }

  const mode = new URL(request.url).searchParams.get("mode");

  if (mode === "handled") {
    const error = new Error("posthog_error_tracking_test_handled");

    await captureServerException(error, {
      distinctId: userId,
      userId,
      source: "api-route",
      feature: "posthog-error-tracking-verification",
      route: "/api/test/posthog-error-tracking",
      sentry: {
        tags: {
          verification_mode: mode,
        },
        extra: {
          statusCode: 500,
        },
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Handled verification error",
      },
      { status: 500 }
    );
  }

  if (mode === "throw") {
    const error = new Error("posthog_error_tracking_test_throw");

    await capturePostHogException(error, {
      distinctId: userId,
      userId,
      source: "api-route",
      feature: "posthog-error-tracking-verification-throw",
      route: "/api/test/posthog-error-tracking",
      sentry: {
        tags: {
          verification_mode: mode,
        },
        extra: {
          statusCode: 500,
        },
      },
    });

    throw error;
  }

  return NextResponse.json(
    { success: false, error: "Invalid mode" },
    { status: 400 }
  );
}
