"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import * as Sentry from "@sentry/nextjs";
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useSignIn } from "@clerk/nextjs";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";

const demoLoginSchema = z.object({
  email: z.string().email("Digite um e-mail válido"),
  password: z.string().min(1, "A senha é obrigatória"),
});

type DemoLoginFormData = z.infer<typeof demoLoginSchema>;

const EXPECTED_DEMO_LOGIN_ERROR_CODES = new Set([
  "form_identifier_not_found",
  "form_password_incorrect",
]);

export function DemoLoginForm({
  className,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  const { signIn, isLoaded, setActive } = useSignIn();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<DemoLoginFormData>({
    resolver: zodResolver(demoLoginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const showInvalidCredentialsToast = () => {
    toast({
      variant: "destructive",
      title: "Erro no login",
      description: "E-mail ou senha inválidos. Tente novamente.",
    });
  };

  const onSubmit = async (data: DemoLoginFormData) => {
    if (!signIn || !isLoaded) return;

    setIsLoading(true);

    try {
      // Start login flow with email
      const signInAttempt = await signIn.create({
        identifier: data.email,
      });

      // Attempt authentication with password
      const completeSignIn = await signInAttempt.attemptFirstFactor({
        strategy: "password",
        password: data.password,
      });

      // Check if login was completed
      if (
        completeSignIn.status === "complete" &&
        completeSignIn.createdSessionId
      ) {
        await setActive({ session: completeSignIn.createdSessionId });
        // Reload page to establish session
        window.location.href = "/";
      } else {
        showInvalidCredentialsToast();
      }
    } catch (error) {
      if (isClerkAPIResponseError(error)) {
        const errorCode = error.errors[0]?.code;

        if (errorCode && EXPECTED_DEMO_LOGIN_ERROR_CODES.has(errorCode)) {
          showInvalidCredentialsToast();
          return;
        }
      }

      Sentry.captureException(error);
      showInvalidCredentialsToast();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <div className="flex justify-center mb-1">
            <Badge variant="outline" className="mb-1">
              ⚠️ DEMO ACCESS
            </Badge>
          </div>
          <div className="flex justify-center mb-4">
            <Image
              src="/icons/logo_positivo.svg"
              alt="Teller"
              width={96}
              height={96}
              className="w-24 h-24"
            />
          </div>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="your@email.com"
                        disabled={isLoading}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder="Your password"
                        disabled={isLoading}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading ? "Signing in..." : "Sign in"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
