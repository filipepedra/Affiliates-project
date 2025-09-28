"use client";

import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";

interface ConnectAccountProps {
  className?: string;
  children?: React.ReactNode;
}

export function ConnectAccount({ className, children }: ConnectAccountProps) {
  const router = useRouter();

  const handleConnectBank = () => {
    router.push("/nova-conexao");
  };

  return (
    <Button className={className} onClick={handleConnectBank}>
      {children || "Nova conexão"}
    </Button>
  );
}
