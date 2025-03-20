"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { X } from "lucide-react";
import { useBankConnection } from "@/hooks/use-bank-connection";
import { useCurrentUser } from "@/hooks/use-current-user";

export function WelcomeBanner() {
  const [isVisible, setIsVisible] = useState(true);
  const { connectBank, isConnecting } = useBankConnection();
  const { user } = useCurrentUser();

  const handleConnectBank = () => {
    if (!user) {
      // Should never happen
      throw new Error("User not found");
    }

    connectBank(user.cpfNumbers);
  };

  if (!isVisible || !user) {
    return null;
  }

  return (
    <Card className="mb-6 bg-primary text-primary-foreground relative">
      <CardContent className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">Bem-vindo ao Teller</h2>
          <p className="mt-2">
            Você ainda não tem nenhuma conta bancária conectada. Conecte suas
            contas bancárias e tenha uma visão completa das suas finanças.
          </p>
        </div>
        <div className="flex gap-4 w-full sm:w-auto">
          <Button
            variant="secondary"
            className="text-primary"
            onClick={handleConnectBank}
            loading={isConnecting}
          >
            Conectar Banco
          </Button>
        </div>
        <Button
          variant="ghost"
          className="h-8 w-8 p-0 absolute top-4 right-4"
          onClick={() => setIsVisible(false)}
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Fechar</span>
        </Button>
      </CardContent>
    </Card>
  );
}
