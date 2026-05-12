"use client";

import { useUser } from "@clerk/nextjs";
import { redirect, usePathname, useSearchParams } from "next/navigation";
import { ComponentType } from "react";
import { HomeLoadingSkeleton } from "@/components/home-loading-skeleton";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    // Show loading state while Clerk is loading
    if (!isLoaded) {
      return <HomeLoadingSkeleton />;
    }

    // Redirect to sign-up if not authenticated
    if (!isSignedIn) {
      // Only redirect with query param if it's not already a sign-in or sign-up page
      if (
        pathname &&
        !pathname.startsWith("/sign-in") &&
        !pathname.startsWith("/sign-up")
      ) {
        // Build the full URL including query parameters
        const fullUrl = searchParams.toString()
          ? `${pathname}?${searchParams.toString()}`
          : pathname;
        const encodedRedirectUrl = encodeURIComponent(fullUrl);
        redirect(`/sign-up?redirectUrl=${encodedRedirectUrl}`);
      } else {
        redirect("/sign-up");
      }
    }

    // Render the protected component if authenticated
    return <WrappedComponent {...props} />;
  };
}
