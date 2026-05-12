"use client";

import { useUser } from "@clerk/nextjs";
import { usePathname, useRouter } from "next/navigation";
import { ComponentType, useEffect, useMemo, useRef } from "react";
import { HomeLoadingSkeleton } from "@/components/home-loading-skeleton";
import { sanitizeInternalRedirectPath } from "@/lib/safe-redirect";

const SIGN_UP_PATH = "/sign-up";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();
    // pathname intentionally excludes the query string. usePathname() never
    // returns search/hash, which is what prevents tokens/codes (Open Finance
    // callbacks, Clerk verification, share tokens) from leaking into the
    // redirectUrl forwarded to /sign-up (CWE-598). Do not switch to
    // window.location.pathname + search or append useSearchParams() here.
    const pathname = usePathname();
    const router = useRouter();
    const redirectedRef = useRef(false);

    const redirectTarget = useMemo(() => {
      if (
        !pathname ||
        pathname.startsWith("/sign-in") ||
        pathname.startsWith("/sign-up")
      ) {
        return SIGN_UP_PATH;
      }
      const safePath = sanitizeInternalRedirectPath(pathname, SIGN_UP_PATH);
      if (safePath === SIGN_UP_PATH) return SIGN_UP_PATH;
      return `${SIGN_UP_PATH}?redirectUrl=${encodeURIComponent(safePath)}`;
    }, [pathname]);

    useEffect(() => {
      if (!isLoaded) return;
      if (isSignedIn) {
        redirectedRef.current = false;
        return;
      }
      if (redirectedRef.current) return;
      redirectedRef.current = true;
      router.replace(redirectTarget);
    }, [isLoaded, isSignedIn, redirectTarget, router]);

    if (!isLoaded || !isSignedIn) {
      return <HomeLoadingSkeleton />;
    }

    return <WrappedComponent {...props} />;
  };
}
