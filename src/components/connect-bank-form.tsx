"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  ShieldCheck,
  Lock,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  initiateBankConnection,
  completeBankConnection,
} from "@/app/actions/bank-connection";

// Mock data for available banks
const availableBanks = [
  {
    id: "bb",
    name: "Banco do Brasil",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#0070af",
  },
  {
    id: "itau",
    name: "Itaú",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#ec7000",
  },
  {
    id: "bradesco",
    name: "Bradesco",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#cc092f",
  },
  {
    id: "caixa",
    name: "Caixa",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#0066b3",
  },
  {
    id: "santander",
    name: "Santander",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#ec0000",
  },
  {
    id: "nubank",
    name: "Nubank",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#820ad1",
  },
  {
    id: "inter",
    name: "Inter",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#ff7a00",
  },
  {
    id: "c6bank",
    name: "C6 Bank",
    logo: "/placeholder.svg?height=60&width=60",
    color: "#242424",
  },
];

export function ConnectBankForm() {
  const [activeStep, setActiveStep] = useState("0");
  const [selectedBank, setSelectedBank] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentId, setConsentId] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Check if we're returning from a bank authorization
  useEffect(() => {
    const status = searchParams.get("status");
    const returnedConsentId = searchParams.get("consent_id");

    if (status === "success" && returnedConsentId && selectedBank) {
      // We've returned from successful authorization
      setActiveStep("2");
      setConsentId(returnedConsentId);

      // In a real app, you would validate the consent_id matches what you expect
    }
  }, [searchParams, selectedBank]);

  const handleBankSelect = (bankId: string) => {
    setSelectedBank(bankId);
    setError(null);
  };

  const handleNextStep = async () => {
    if (activeStep === "0") {
      if (!selectedBank) {
        setError("Por favor, selecione um banco para continuar.");
        return;
      }
      setActiveStep("1");
      setError(null);
    } else if (activeStep === "1") {
      setLoading(true);
      setError(null);

      try {
        const formData = new FormData();
        formData.append("bankId", selectedBank);

        const response = await initiateBankConnection(formData);

        if (response.success && response.redirectUrl) {
          setConsentId(response.consentId || null);
          setActiveStep("2");

          // In a real app, you would redirect to the bank's authorization page
          // window.location.href = response.redirectUrl
        } else {
          setError(response.message);
        }
      } catch (err) {
        setError("Ocorreu um erro ao iniciar a conexão. Tente novamente.");
        console.error(err);
      } finally {
        setLoading(false);
      }
    } else if (activeStep === "2") {
      setLoading(true);
      setError(null);

      try {
        const formData = new FormData();
        formData.append("bankId", selectedBank);
        formData.append("consentId", consentId || "");

        const response = await completeBankConnection(formData);

        if (response.success) {
          toast({
            title: "Banco conectado com sucesso!",
            description:
              "Você agora pode visualizar suas informações financeiras.",
          });
          router.push("/");
        } else {
          setError(response.message);
        }
      } catch (err) {
        setError("Ocorreu um erro ao finalizar a conexão. Tente novamente.");
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
  };

  const getSelectedBankName = () => {
    const bank = availableBanks.find((bank) => bank.id === selectedBank);
    return bank ? bank.name : "";
  };

  const getSelectedBankColor = () => {
    const bank = availableBanks.find((bank) => bank.id === selectedBank);
    return bank ? bank.color : "#000000";
  };

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-3xl font-bold">Conectar Novo Banco</h1>

      <Card>
        <CardHeader>
          <CardTitle>Open Finance Brasil</CardTitle>
          <CardDescription>
            Conecte suas contas bancárias de forma segura através do Open
            Finance
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <Alert variant="destructive" className="mb-6">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Erro</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {/* Custom Step Indicator */}
          <div className="mb-6">
            <div className="flex w-full items-center">
              <div className="flex items-center">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full border ${
                    Number.parseInt(activeStep) > 0
                      ? "bg-primary text-primary-foreground"
                      : "bg-background"
                  }`}
                >
                  {Number.parseInt(activeStep) > 0 ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <span className="text-sm">1</span>
                  )}
                </div>
                <div className="ml-3">
                  <p className="text-sm font-medium leading-none">
                    Selecione o banco
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Escolha sua instituição financeira
                  </p>
                </div>
              </div>

              <div className="mx-2 h-[2px] grow bg-muted" />

              <div className="flex items-center">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full border ${
                    Number.parseInt(activeStep) > 1
                      ? "bg-primary text-primary-foreground"
                      : activeStep === "1"
                        ? "border-primary"
                        : "bg-background"
                  }`}
                >
                  {Number.parseInt(activeStep) > 1 ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <span className="text-sm">2</span>
                  )}
                </div>
                <div className="ml-3">
                  <p className="text-sm font-medium leading-none">
                    Autorizações
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Configurar permissões
                  </p>
                </div>
              </div>

              <div className="mx-2 h-[2px] grow bg-muted" />

              <div className="flex items-center">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full border ${
                    Number.parseInt(activeStep) > 2
                      ? "bg-primary text-primary-foreground"
                      : activeStep === "2"
                        ? "border-primary"
                        : "bg-background"
                  }`}
                >
                  {Number.parseInt(activeStep) > 2 ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <span className="text-sm">3</span>
                  )}
                </div>
                <div className="ml-3">
                  <p className="text-sm font-medium leading-none">Conectar</p>
                  <p className="text-sm text-muted-foreground">
                    Finalizar integração
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Step Content */}
          <div>
            {activeStep === "0" && (
              <div className="mt-4 space-y-4">
                <RadioGroup
                  value={selectedBank}
                  onValueChange={handleBankSelect}
                >
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                    {availableBanks.map((bank) => (
                      <div key={bank.id} className="relative">
                        <RadioGroupItem
                          value={bank.id}
                          id={`bank-${bank.id}`}
                          className="peer sr-only"
                        />
                        <Label
                          htmlFor={`bank-${bank.id}`}
                          className="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary"
                        >
                          <div
                            className="mb-3 flex h-[60px] w-[60px] items-center justify-center rounded-full"
                            style={{ backgroundColor: bank.color }}
                          >
                            <span className="text-xl font-bold text-white">
                              {bank.name.charAt(0)}
                            </span>
                          </div>
                          <span className="text-center text-sm">
                            {bank.name}
                          </span>
                        </Label>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
              </div>
            )}

            {activeStep === "1" && (
              <div className="mt-4 space-y-4">
                <div className="rounded-md border p-4">
                  <div className="flex items-start gap-4">
                    <ShieldCheck className="mt-0.5 h-5 w-5 text-primary" />
                    <div>
                      <h3 className="font-medium">Dados compartilhados</h3>
                      <p className="text-sm text-muted-foreground">
                        Ao conectar com {getSelectedBankName()}, você permitirá
                        acesso às seguintes informações:
                      </p>
                      <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">
                        <li>Saldos e extratos de contas</li>
                        <li>Limites e faturas de cartões de crédito</li>
                        <li>Histórico de transações</li>
                        <li>Dados cadastrais</li>
                      </ul>
                    </div>
                  </div>
                </div>

                <div className="rounded-md border p-4">
                  <div className="flex items-start gap-4">
                    <Lock className="mt-0.5 h-5 w-5 text-primary" />
                    <div>
                      <h3 className="font-medium">Segurança</h3>
                      <p className="text-sm text-muted-foreground">
                        Seus dados são protegidos e criptografados. Você poderá
                        revogar este acesso a qualquer momento.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeStep === "2" && (
              <div className="mt-4">
                <Card>
                  <CardContent className="pt-6">
                    <div className="flex flex-col items-center text-center">
                      <div
                        className="mb-4 rounded-full p-4"
                        style={{
                          backgroundColor: `${getSelectedBankColor()}20`,
                        }}
                      >
                        <ExternalLink
                          className="h-8 w-8"
                          style={{ color: getSelectedBankColor() }}
                        />
                      </div>
                      <h3 className="mb-2 text-lg font-medium">
                        Redirecionamento para {getSelectedBankName()}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Você será redirecionado para o site do{" "}
                        {getSelectedBankName()} para autorizar a conexão. Após a
                        autorização, você retornará automaticamente para o
                        Teller.
                      </p>

                      {consentId && (
                        <div className="mt-4 w-full rounded-md bg-muted p-3 text-left">
                          <p className="text-xs font-medium">
                            ID de Consentimento:
                          </p>
                          <p className="text-xs text-muted-foreground break-all">
                            {consentId}
                          </p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </CardContent>
        <CardFooter className="flex justify-between">
          <Button
            variant="outline"
            onClick={() => {
              if (activeStep === "1") setActiveStep("0");
              if (activeStep === "2") setActiveStep("1");
              setError(null);
            }}
            disabled={activeStep === "0" || loading}
          >
            Voltar
          </Button>
          <Button
            onClick={handleNextStep}
            disabled={(activeStep === "0" && !selectedBank) || loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {activeStep === "2" ? "Conectando..." : "Processando..."}
              </>
            ) : activeStep === "2" ? (
              "Conectar ao banco"
            ) : (
              "Continuar"
            )}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
