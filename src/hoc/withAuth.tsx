"use client";

import { useUser } from "@clerk/nextjs";
import { usePathname, useRouter } from "next/navigation";
import { ComponentType, useEffect, useMemo } from "react";
import { HomeLoadingSkeleton } from "@/components/home-loading-skeleton";
import { sanitizeInternalRedirectPath } from "@/lib/safe-redirect";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();
    const pathname = usePathname();
    const router = useRouter();

    const redirectTarget = useMemo(() => {
      if (
        pathname &&
        !pathname.startsWith("/sign-in") &&
        !pathname.startsWith("/sign-up")
      ) {
        const safePath = sanitizeInternalRedirectPath(pathname, "");
        if (safePath) {
          return `/sign-up?redirectUrl=${encodeURIComponent(safePath)}`;
        }
      }
      return "/sign-up";
    }, [pathname]);

    useEffect(() => {
      if (!isLoaded) return;
      if (isSignedIn) return;
      router.replace(redirectTarget);
    }, [isLoaded, isSignedIn, redirectTarget, router]);

    if (!isLoaded || !isSignedIn) {
      return <HomeLoadingSkeleton />;
    }

    return <WrappedComponent {...props} />;
  };
}
