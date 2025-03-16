"use client";

import { useUser } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { ComponentType } from "react";
import { Spinner } from "@/components/ui/spinner";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();

    // Show loading state while Clerk is loading
    if (!isLoaded) {
      return <Spinner fullscreen size="lg" />;
    }

    // Redirect to sign-in if not authenticated
    if (!isSignedIn) {
      redirect("/sign-in");
    }

    // Render the protected component if authenticated
    return <WrappedComponent {...props} />;
  };
}
