import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface BankLogoProps {
  logo?: string;
  name?: string;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
}

const sizeClasses = {
  sm: "h-6 w-6",
  md: "h-8 w-8",
  lg: "h-10 w-10",
  xl: "h-12 w-12",
  "2xl": "h-16 w-16",
};

export function BankLogo({ logo, name, size = "md" }: BankLogoProps) {
  return (
    <Avatar className={sizeClasses[size]}>
      {logo && <AvatarImage src={logo} alt={name} />}
      <AvatarFallback>
        {name
          ?.split(" ")
          .map((n: string) => n[0])
          .join("")}
      </AvatarFallback>
    </Avatar>
  );
}
