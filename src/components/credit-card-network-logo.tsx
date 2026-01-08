import Image from "next/image";

interface CreditCardNetworkLogoProps {
  network: string;
  size?: "sm" | "md" | "lg";
}

const sizeClasses = {
  sm: "h-4 w-8",
  md: "h-5 w-10",
  lg: "h-6 w-12",
};

const sizePixels = {
  sm: { width: 32, height: 16 },
  md: { width: 40, height: 20 },
  lg: { width: 48, height: 24 },
};

export function CreditCardNetworkLogo({
  network,
  size = "md",
}: CreditCardNetworkLogoProps) {
  const getNetworkLogoPath = (networkName: string): string => {
    const networkLower = networkName.toLowerCase();

    if (networkLower.includes("visa")) {
      return "/credit-card-logos/visa.svg";
    }

    if (
      networkLower.includes("mastercard") ||
      networkLower.includes("master")
    ) {
      return "/credit-card-logos/mastercard.svg";
    }

    if (networkLower.includes("elo")) {
      return "/credit-card-logos/elo.svg";
    }

    if (
      networkLower.includes("american express") ||
      networkLower.includes("amex")
    ) {
      return "/credit-card-logos/amex.svg";
    }

    if (networkLower.includes("diners")) {
      return "/credit-card-logos/diners.svg";
    }

    if (networkLower.includes("discover")) {
      return "/credit-card-logos/discover.svg";
    }

    if (networkLower.includes("jcb")) {
      return "/credit-card-logos/jcb.svg";
    }

    if (networkLower.includes("maestro")) {
      return "/credit-card-logos/maestro.svg";
    }

    if (networkLower.includes("mir")) {
      return "/credit-card-logos/mir.svg";
    }

    if (networkLower.includes("unionpay")) {
      return "/credit-card-logos/unionpay.svg";
    }

    if (networkLower.includes("hipercard")) {
      return "/credit-card-logos/hipercard.svg";
    }

    if (networkLower.includes("hiper")) {
      return "/credit-card-logos/hiper.svg";
    }

    // Fallback para redes não reconhecidas
    return "/credit-card-logos/generic.svg";
  };

  const { width, height } = sizePixels[size];

  return (
    <Image
      src={getNetworkLogoPath(network)}
      alt={network}
      width={width}
      height={height}
      className={`${sizeClasses[size]} object-contain`}
    />
  );
}
