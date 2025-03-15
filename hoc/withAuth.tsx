"use client";

import { useUser } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { ComponentType } from "react";

export function withAuth<P extends object>(WrappedComponent: ComponentType<P>) {
  return function ProtectedRoute(props: P) {
    const { isSignedIn, isLoaded } = useUser();

    // Show loading state while Clerk is loading
    if (!isLoaded) {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-600"></div>
        </div>
      );
    }

    // Redirect to sign-in if not authenticated
    if (!isSignedIn) {
      redirect("/sign-in");
    }

    // Render the protected component if authenticated
    return <WrappedComponent {...props} />;
  };
}
