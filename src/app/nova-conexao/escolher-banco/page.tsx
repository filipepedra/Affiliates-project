"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { Landmark, Check } from "lucide-react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useInstitutions } from "@/hooks/use-institutions";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { toast } from "sonner";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useState } from "react";
import Image from "next/image";

function EscolherBancoPage() {
  const { user } = useCurrentUser();
  const { data: institutions, isLoading, error } = useInstitutions();
  const { connectBank, isConnecting } = useBankConnection();
  const [selectedBank, setSelectedBank] = useState<{
    value: string;
    label: string;
    logo?: string;
    description?: string;
    originalId?: string;
  } | null>(null);
  const [showResults, setShowResults] = useState(false);

  // Transform institutions from API to combobox format
  const banks =
    institutions?.map(institution => ({
      value: institution.AuthorisationServerId, // Usar AuthorisationServerId em vez de id
      label: institution.CustomerFriendlyName,
      logo: institution.CustomerFriendlyLogoUri,
      description: institution.CustomerFriendlyDescription,
      originalId: institution.id, // Manter id original para referência
    })) || [];

  const handleContinue = () => {
    if (!selectedBank) {
      toast.error("Selecione um banco para continuar");
      return;
    }

    if (!user?.cpfNumbers) {
      toast.error("CPF do usuário não encontrado");
      return;
    }

    // Definir permissões padrão baseadas na documentação da API
    const permissions = [
      "ACCOUNTS_READ",
      "ACCOUNTS_OVERDRAFT_LIMITS_READ",
      "ACCOUNTS_BALANCES_READ",
      "ACCOUNTS_TRANSACTIONS_READ",
      "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
      "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
      "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
      "CREDIT_CARDS_ACCOUNTS_READ",
      "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
      "CUSTOMERS_PERSONAL_ADITTIONALINFO_READ",
      "CUSTOMERS_PERSONAL_IDENTIFICATIONS_READ",
      "RESOURCES_READ",
    ];

    connectBank({
      cpf: user.cpfNumbers,
      institution: selectedBank,
      permissions,
    });
  };

  return (
    <Layout showTellerButton={false}>
      <div className="mx-auto max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border">
          <CardHeader className="text-center pt-8">
            <div className="flex justify-center mb-6">
              <div className="w-16 h-16 bg-gradient-to-br from-primary via-primary/90 to-primary/70 rounded-xl flex items-center justify-center shadow-lg">
                <Landmark className="w-8 h-8 text-white drop-shadow-sm" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              Selecionar banco
            </CardTitle>

            <div className="bg-muted rounded-xl p-4 mb-4">
              <div className="space-y-2">
                <div className="text-sm">
                  <span className="font-medium">CPF:</span>{" "}
                  {user?.cpf || "Carregando..."}
                </div>
                <div className="text-sm">
                  <span className="font-medium">Objetivo:</span> compartilhar
                  dados
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="space-y-2">
              <label className="text-sm font-medium">Selecione seu banco</label>

              {/* Banco selecionado */}
              {selectedBank && (
                <div className="flex items-center p-3 bg-muted rounded-lg">
                  {selectedBank.logo && (
                    <Image
                      src={selectedBank.logo}
                      alt="Logo do banco"
                      width={24}
                      height={24}
                      className="w-6 h-6 mr-3 rounded-sm"
                      onError={e => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                  <span className="font-medium">{selectedBank.label}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-6 w-6 p-0"
                    onClick={() => setSelectedBank(null)}
                  >
                    ×
                  </Button>
                </div>
              )}

              {/* Command para busca */}
              <Command className="border rounded-lg">
                <CommandInput
                  placeholder="Digite o nome do banco..."
                  className="h-10"
                  onValueChange={value => {
                    setShowResults(value.length > 0);
                  }}
                />
                {showResults && (
                  <CommandList>
                    {isLoading ? (
                      <div className="p-4 text-center text-sm text-muted-foreground">
                        Carregando bancos...
                      </div>
                    ) : error ? (
                      <div className="p-4 text-center text-sm text-destructive">
                        Erro ao carregar bancos. Tente novamente.
                      </div>
                    ) : (
                      <>
                        <CommandEmpty>Nenhum banco encontrado.</CommandEmpty>
                        <CommandGroup>
                          {banks.map(bank => (
                            <CommandItem
                              key={bank.value}
                              value={bank.label}
                              onSelect={() => {
                                setSelectedBank(bank);
                                setShowResults(false);
                              }}
                              className="flex items-center cursor-pointer"
                            >
                              <Check
                                className={`mr-2 h-4 w-4 ${
                                  selectedBank?.value === bank.value
                                    ? "opacity-100"
                                    : "opacity-0"
                                }`}
                              />
                              <div className="flex items-center">
                                {bank.logo && (
                                  <Image
                                    src={bank.logo}
                                    alt="Logo do banco"
                                    width={24}
                                    height={24}
                                    className="w-6 h-6 mr-2 rounded-sm"
                                    onError={e => {
                                      e.currentTarget.style.display = "none";
                                    }}
                                  />
                                )}
                                {bank.label}
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </>
                    )}
                  </CommandList>
                )}
              </Command>
            </div>

            <Button
              className="w-full mt-12"
              size="lg"
              onClick={handleContinue}
              disabled={isConnecting}
            >
              {isConnecting ? "Conectando..." : "Continuar"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default EscolherBancoPage;
