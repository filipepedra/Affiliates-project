"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import Image from "next/image";

const demoLoginSchema = z.object({
  email: z.string().email("Please enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

type DemoLoginFormData = z.infer<typeof demoLoginSchema>;

export function DemoLoginForm({
  className,
  ...props
}: React.ComponentPropsWithoutRef<"div">) {
  const { signIn, isLoaded } = useSignIn();
  const router = useRouter();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);

  const form = useForm<DemoLoginFormData>({
    resolver: zodResolver(demoLoginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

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
      if (completeSignIn.status === "complete") {
        // Set the active session before redirecting
        await signIn.setActive({ session: completeSignIn.createdSessionId });

        // Provide user feedback
        toast({
          title: "Success",
          description: "Redirecting...",
        });

        // Redirect to home
        router.push("/");
      } else {
        const description = completeSignIn.errors?.[0]?.longMessage ?? "Failed to sign in. Please try again.";
        toast({
          variant: "destructive",
          title: "Error",
          description,
        });
      }
    } catch (error: any) {
      const description = error.errors?.[0]?.longMessage ?? "Invalid credentials";
      toast({
        variant: "destructive",
        title: "Error",
        description,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <div className="flex justify-center mb-2">
            <Badge variant="outline" className="mb-2">
              ⚠️  DEMO ACCESS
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

              <Button
                type="submit"
                className="w-full"
                disabled={isLoading}
              >
                {isLoading ? "Signing in..." : "Sign in"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
