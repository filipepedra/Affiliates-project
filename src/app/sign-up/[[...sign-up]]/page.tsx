"use client";

import { Logo } from "@/components/logo";
import { SignUp } from "@clerk/nextjs";
import { useSearchParams } from "next/navigation";

export default function SignUpPage() {
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get("redirectUrl");

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
      <div className="max-w-md w-full px-6 py-8">
        <div className="flex justify-center mb-4">
          <Logo linkToHome={false} />
        </div>
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            Crie sua conta
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            Comece a usar sua conta gratuita hoje
          </p>
        </div>

        <SignUp
          forceRedirectUrl={redirectUrl || "/welcome"}
          signInUrl="/sign-in"
          appearance={{
            elements: {
              formButtonPrimary:
                "bg-blue-600 hover:bg-blue-700 text-sm normal-case",
              card: "bg-white dark:bg-gray-800 shadow-none",
              headerTitle: "text-gray-900 dark:text-white",
              headerSubtitle: "text-gray-600 dark:text-gray-400",
              socialButtonsBlockButton:
                "border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700",
              socialButtonsBlockButtonText:
                "text-gray-600 dark:text-gray-400 font-normal",
              dividerLine: "bg-gray-200 dark:bg-gray-700",
              dividerText: "text-gray-600 dark:text-gray-400",
              formFieldLabel: "text-gray-700 dark:text-gray-300",
              formFieldInput:
                "border-gray-200 dark:border-gray-700 focus:border-blue-500 dark:focus:border-blue-500",
              footerActionLink:
                "text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300",
            },
          }}
        />
      </div>
    </div>
  );
}
