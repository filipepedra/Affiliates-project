"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { trackPageView } from "@/lib/analytics";
import { Suspense } from "react";
import { usePostHog } from "posthog-js/react";

export function AnalyticsProvider() {
  return (
    <Suspense fallback={null}>
      <AnalyticsProviderContent />
    </Suspense>
  );
}

function AnalyticsProviderContent() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useUser();
  const posthog = usePostHog();
  const userEmail =
    user?.primaryEmailAddress?.emailAddress || user?.emailAddresses[0]?.emailAddress;

  useEffect(() => {
    if (pathname) {
      // Track page view
      trackPageView(pathname);
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    if (user?.id) {
      posthog?.identify(user.id, {
        email: userEmail,
        firstName: user.firstName,
        lastName: user.lastName,
      });
      return;
    }

    posthog?.reset();
  }, [
    posthog,
    user?.id,
    user?.firstName,
    user?.lastName,
    userEmail,
  ]);

  return null;
}
