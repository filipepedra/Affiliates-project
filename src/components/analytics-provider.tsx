"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import posthog from "posthog-js";
import { identifyUser, trackPageView } from "@/lib/analytics";
import { Suspense } from "react";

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
  const { user, isLoaded } = useUser();

  useEffect(() => {
    if (pathname) {
      // Track page view
      trackPageView(pathname);
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    if (user?.id) {
      posthog.identify(user.id);
      const userEmail =
        user.primaryEmailAddress?.emailAddress ||
        user.emailAddresses[0]?.emailAddress;

      if (userEmail) {
        identifyUser(userEmail, {
          firstName: user.firstName,
          lastName: user.lastName,
          id: user.id,
        });
      }

      return;
    }

    posthog.reset();
  }, [isLoaded, user]);

  return null;
}
