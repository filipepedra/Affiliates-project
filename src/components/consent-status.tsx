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
          className:
            "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-400",
          variant: "secondary" as const,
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
      default:
        return {
          variant: "secondary" as const,
          text: "Desconhecido",
        };
    }
  };

  const config = getStatusConfig(status);

  return (
    <Badge className={config.className} variant={config.variant}>
      {config.text}
    </Badge>
  );
}
