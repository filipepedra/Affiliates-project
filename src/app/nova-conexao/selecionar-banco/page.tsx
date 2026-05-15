"use client";

import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { TitleHeader } from "@/components/title-header";
import { useIsMobileApp } from "@/hooks/use-is-mobile-app";
import { useSafeBack } from "@/hooks/use-safe-back";
import { Landmark, X } from "lucide-react";
import { useInstitutions } from "@/hooks/use-institutions";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { useBankSelection } from "@/contexts/BankSelectionContext";
import { useConsents } from "@/hooks/use-consents";
import { toast } from "@/hooks/use-toast";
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
import filteredServers from "@/data/filtered-authorization-server-id.json";
import { Loader2 } from "lucide-react";
import { hasAuthorizedConsentForBrand } from "@/lib/consents/reconnect-gate";
import { DUPLICATE_BANK_CONNECTION_MESSAGE } from "@/lib/consents/reconnect-messages";

// Função para normalizar texto removendo acentos
const normalizeText = (text: string): string => {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Remove diacritics
    .toLowerCase();
};

function EscolherBancoPage() {
  const router = useRouter();
  const isMobileApp = useIsMobileApp();
  const safeBack = useSafeBack();
  const { data: institutions, isLoading } = useInstitutions();
  const { isConnecting } = useBankConnection();
  const { selectedBank, setSelectedBank } = useBankSelection();
  const { syncConsentsAsync } = useConsents();
  const [showResults, setShowResults] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  // Transform institutions from API to combobox format, filtering out blocked servers
  const banks =
    institutions
      ?.filter(
        institution =>
          !filteredServers.includes(institution.AuthorisationServerId)
      )
      .reduce((uniqueBanks: typeof institutions, institution) => {
        // Check if bank with same name and AuthorisationServerId already exists
        const isDuplicate = uniqueBanks.some(
          existing =>
            existing.CustomerFriendlyName ===
              institution.CustomerFriendlyName &&
            existing.AuthorisationServerId === institution.AuthorisationServerId
        );

        if (!isDuplicate) {
          uniqueBanks.push(institution);
        }

        return uniqueBanks;
      }, [])
      .map(institution => ({
        value: institution.AuthorisationServerId,
        label: institution.CustomerFriendlyName,
        logo: institution.CustomerFriendlyLogoUri,
        description: institution.CustomerFriendlyDescription,
        originalId: institution.id,
      })) || [];

  const handleContinue = async () => {
    if (!selectedBank) {
      toast({
        variant: "destructive",
        description: "Selecione um banco para continuar",
      });
      return;
    }

    setIsProcessing(true);
    try {
      // Sincronizar consentimentos antes do check
      const syncResult = await syncConsentsAsync();

      const hasExistingConsent = hasAuthorizedConsentForBrand(
        syncResult.consents,
        selectedBank.value
      );

      if (hasExistingConsent) {
        toast({
          variant: "destructive",
          description: DUPLICATE_BANK_CONNECTION_MESSAGE,
        });
        return;
      }

      // Redirecionar para a página de detalhes
      router.push("/nova-conexao/detalhes");
    } catch (error) {
      console.error("Error syncing consents:", error);
      toast({
        variant: "destructive",
        description: "Erro ao sincronizar consentimentos. Tente novamente.",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Layout showTellerButton={false}>
      {isMobileApp && (
        <TitleHeader
          titleText="Selecionar banco"
          backButtonFunction={safeBack}
        />
      )}
      <div className="mx-auto w-full max-w-[400px]">
        <Card className="shadow-none border-0 md:shadow-lg md:border w-full">
          <CardHeader className="text-center pt-4 sm:pt-12 px-0 lg:px-6">
            <div className="flex justify-center mb-6">
              <div className="w-16 h-16 bg-gradient-to-br from-primary via-primary/90 to-primary/70 rounded-xl flex items-center justify-center shadow-lg">
                <Landmark className="w-8 h-8 text-white drop-shadow-sm" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold pb-3">
              Selecionar banco
            </CardTitle>
          </CardHeader>

          <CardContent className="space-y-6 px-0 lg:px-6">
            <div className="space-y-2">
              {/* Command para busca - só aparece quando não há banco selecionado */}
              {!selectedBank && (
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
                      ) : (
                        <>
                          <CommandEmpty>Nenhum banco encontrado.</CommandEmpty>
                          <CommandGroup>
                            {banks.map(bank => (
                              <CommandItem
                                key={bank.originalId}
                                value={`${normalizeText(bank.label)} ${bank.value}`}
                                onSelect={() => {
                                  setSelectedBank(bank);
                                  setShowResults(false);
                                }}
                                className="flex items-center cursor-pointer"
                              >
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
              )}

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
                    className="ml-auto h-8 w-8 p-0"
                    onClick={() => setSelectedBank(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>

            <Button
              className="w-full mt-12"
              size="lg"
              onClick={handleContinue}
              disabled={isConnecting || isProcessing}
            >
              {isProcessing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processando...
                </>
              ) : isConnecting ? (
                "Conectando..."
              ) : (
                "Continuar"
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default EscolherBancoPage;
