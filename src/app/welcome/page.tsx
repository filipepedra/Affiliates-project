"use client";

import { useEffect } from "react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { MonthStartDayPicker } from "@/components/month-start-day-picker";
import { isValidCpf } from "@/lib/validations/cpf";

const formSchema = z.object({
  cpf: z.string().min(14, "CPF é obrigatório").refine(isValidCpf, {
    message: "CPF inválido",
  }),
  monthStartDay: z.number().min(1).max(28).default(1).optional(),
});

type FormData = z.infer<typeof formSchema>;

function WelcomePage() {
  const { isLoaded } = useUser();
  const router = useRouter();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();

  const { user, isLoading } = useCurrentUser();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      cpf: user?.cpf || "",
      monthStartDay: user?.monthStartDay || 1,
    },
  });

  // Atualizar o formulário quando o usuário for carregado
  useEffect(() => {
    if (user) {
      form.reset({
        cpf: user.cpf || "",
        monthStartDay: user.monthStartDay || 1,
      });
    }
  }, [user, form]);

  const setupMutation = useMutation({
    mutationFn: setupUser,
    onSuccess: () => {
      router.push("/conectar-banco");
    },
  });

  const onSubmit = ({ cpf, monthStartDay }: FormData) => {
    setupMutation.mutate({
      cpf,
      ...(monthStartDay && { monthStartDay }),
    });
  };

  if (isLoading || !isLoaded) {
    return <Spinner fullscreen size="lg" />;
  }

  if (user?.cpf) {
    redirect("/conectar-banco");
  }

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader titleText="Bem-vindo" backButtonFunction={safeBack} />
      )}
      <div className="mx-auto w-full max-w-md">
        <Card className="shadow-none border-0 md:shadow-lg md:border w-full">
          <CardHeader className="text-center pt-8 p-0 md:p-6 md:pt-8">
            <CardTitle className="text-center text-2xl mt-6 mb-9">
              Bem-vindo ao Teller
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 md:p-6 md:pt-0">
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="space-y-6"
              >
                <FormField
                  control={form.control}
                  name="cpf"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <InputMask
                          mask="999.999.999-99"
                          {...field}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                          placeholder="Digite seu CPF"
                        />
                      </FormControl>
                      <FormDescription className="text-xs text-muted-foreground text-pretty">
                        Precisamos do seu CPF para conseguir conectar sua conta
                        com os seus bancos.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="monthStartDay"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <MonthStartDayPicker
                          value={field.value || 1}
                          onChange={field.onChange}
                          trigger={
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full justify-start font-normal"
                            >
                              Dia {String(field.value || 1).padStart(2, "0")}
                            </Button>
                          }
                        />
                      </FormControl>
                      <FormDescription className="text-xs text-muted-foreground text-pretty">
                        Escolha qual dia será considerado como início do mês
                        para seus relatórios financeiros.
                      </FormDescription>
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
      </div>
    </Layout>
  );
}

export default withAuth(WelcomePage);
