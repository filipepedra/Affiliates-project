"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { trackPageView, identifyUser } from "@/lib/analytics";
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
  const { user } = useUser();

  useEffect(() => {
    if (pathname) {
      // Track page view
      trackPageView(pathname);
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    if (user?.emailAddresses[0]?.emailAddress) {
      // Identify user when they log in
      identifyUser(user.emailAddresses[0].emailAddress, {
        firstName: user.firstName,
        lastName: user.lastName,
        id: user.id,
      });
    }
  }, [user]);

  return null;
}
