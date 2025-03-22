import { Badge } from "@/components/ui/badge";
import { ConsentStatus as PrismaConsentStatus } from "@prisma/client";

interface ConsentStatusProps {
  status: PrismaConsentStatus | null;
}

export function ConsentStatus({ status }: ConsentStatusProps) {
  const getStatusConfig = (status: PrismaConsentStatus | null) => {
    switch (status) {
      case "AUTHORISED":
        return {
          variant: "success" as const,
          text: "Ativo",
        };
      case "AWAITING_AUTHORIZATION":
        return {
          variant: "secondary" as const,
          text: "Pendente",
        };
      case "REJECTED":
        return {
          variant: "destructive" as const,
          text: "Rejeitado",
        };
      case "EXPIRED":
        return {
          variant: "destructive" as const,
          text: "Expirado",
        };
      default:
        return {
          variant: "secondary" as const,
          text: "Desconhecido",
        };
    }
  };

  const config = getStatusConfig(status);

  return <Badge variant={config.variant}>{config.text}</Badge>;
}
