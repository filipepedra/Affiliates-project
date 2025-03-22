"use client";

import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useBankConnection } from "@/hooks/use-bank-connection";

interface ConnectAccountProps {
  className?: string;
  children?: React.ReactNode;
}

export function ConnectAccount({ className, children }: ConnectAccountProps) {
  const { user } = useCurrentUser();
  const { connectBank, isConnecting } = useBankConnection();

  const handleConnectBank = () => {
    if (!user) {
      throw new Error("User not found");
    }

    connectBank(user.cpfNumbers);
  };

  return (
    <Button
      className={className}
      onClick={handleConnectBank}
      loading={isConnecting}
    >
      {children || "Conectar conta"}
    </Button>
  );
}
