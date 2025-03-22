import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface BankLogoProps {
  logo?: string;
  bankName: {
    longName: string;
    shortName?: string;
  };
  size?: "sm" | "md" | "lg";
}

const sizeClasses = {
  sm: "h-6 w-6",
  md: "h-8 w-8",
  lg: "h-10 w-10",
};

export function BankLogo({ logo, bankName, size = "md" }: BankLogoProps) {
  return (
    <Avatar className={sizeClasses[size]}>
      {logo && <AvatarImage src={logo} alt={bankName.longName} />}
      <AvatarFallback>
        {bankName.shortName
          ?.split(" ")
          .map((n: string) => n[0])
          .join("")}
      </AvatarFallback>
    </Avatar>
  );
}
