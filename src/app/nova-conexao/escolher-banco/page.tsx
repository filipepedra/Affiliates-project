"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Layout } from "@/components/layout";
import { Landmark, Check, ChevronsUpDown } from "lucide-react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useInstitutions } from "@/hooks/use-institutions";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useState } from "react";

function EscolherBancoPage() {
  const { user } = useCurrentUser();
  const { data: institutions, isLoading, error } = useInstitutions();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  // Transform institutions from API to combobox format
  const banks =
    institutions?.map(institution => ({
      value: institution.id,
      label: institution.CustomerFriendlyName,
      logo: institution.CustomerFriendlyLogoUri,
      description: institution.CustomerFriendlyDescription,
    })) || [];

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
              <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between"
                    disabled={isLoading}
                  >
                    {isLoading
                      ? "Carregando bancos..."
                      : value
                        ? banks.find(bank => bank.value === value)?.label
                        : "Selecione um banco..."}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-full p-0">
                  <Command>
                    <CommandInput placeholder="Buscar banco..." />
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
                                value={bank.value}
                                onSelect={currentValue => {
                                  setValue(
                                    currentValue === value ? "" : currentValue
                                  );
                                  setOpen(false);
                                }}
                              >
                                <Check
                                  className={`mr-2 h-4 w-4 ${
                                    value === bank.value
                                      ? "opacity-100"
                                      : "opacity-0"
                                  }`}
                                />
                                {bank.label}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </>
                      )}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            <Button className="w-full mt-12" size="lg">
              Continuar
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

export default EscolherBancoPage;
