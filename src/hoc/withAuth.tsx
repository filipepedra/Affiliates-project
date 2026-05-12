"use client";

import { useUser } from "@clerk/nextjs";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ComponentType, useEffect, useMemo } from "react";
import { HomeLoadingSkeleton } from "@/components/home-loading-skeleton";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const router = useRouter();

    const searchParamsString = searchParams?.toString() ?? "";
    const redirectTarget = useMemo(() => {
      if (
        pathname &&
        !pathname.startsWith("/sign-in") &&
        !pathname.startsWith("/sign-up")
      ) {
        const fullUrl = searchParamsString
          ? `${pathname}?${searchParamsString}`
          : pathname;
        return `/sign-up?redirectUrl=${encodeURIComponent(fullUrl)}`;
      }
      return "/sign-up";
    }, [pathname, searchParamsString]);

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
