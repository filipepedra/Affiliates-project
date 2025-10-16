"use client";

import { withAuth } from "@/hoc/withAuth";
import { setupUser } from "@/lib/api";
import { useUser } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { redirect, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import InputMask from "react-input-mask";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Layout } from "@/components/layout";

const formSchema = z.object({
  cpf: z
    .string()
    .min(14, "CPF é obrigatório")
    .refine(val => val.replace(/[^0-9]/g, "").length === 11, {
      message: "CPF inválido",
    }),
});

type FormData = z.infer<typeof formSchema>;

function WelcomePage() {
  const { user: clerkUser, isLoaded } = useUser();
  const router = useRouter();

  const { user, isLoading } = useCurrentUser();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
  });

  const setupMutation = useMutation({
    mutationFn: setupUser,
    onSuccess: () => {
      router.push("/conectar-banco");
    },
  });

  const onSubmit = ({ cpf }: FormData) => {
    setupMutation.mutate({
      cpf,
    });
  };

  if (isLoading || !isLoaded) {
    return <Spinner fullscreen size="lg" />;
  }

  // If user has a real CPF (not temporary), redirect to connect bank page
  if (user?.cpf && !user.cpf.startsWith("temp_")) {
    redirect("/conectar-banco");
  }

  // If there's an error (user not found in database), show the form to create user
  // The form will be rendered below

  return (
    <Layout>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center">
            Bem-vindo ao Teller, {clerkUser?.fullName}
          </CardTitle>
          <CardDescription className="text-center text-pretty">
            Precisamos do seu CPF para conseguir conectar sua conta com os seus
            bancos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="cpf"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>CPF</FormLabel>
                    <FormControl>
                      <InputMask
                        mask="999.999.999-99"
                        {...field}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                        placeholder="Digite seu CPF"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {setupMutation.isError && (
                <div className="text-destructive text-sm text-center">
                  {setupMutation.error instanceof Error
                    ? setupMutation.error.message
                    : "Algo deu errado"}
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={setupMutation.isPending}
              >
                {setupMutation.isPending
                  ? "Completando..."
                  : "Completar cadastro"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </Layout>
  );
}

export default withAuth(WelcomePage);
