import Image from "next/image";
import Link from "next/link";
import { useTheme } from "next-themes";

export function Logo() {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <Link href="/" className="flex items-center space-x-2">
      <Image
        src={isDark ? "/icons/logo_negativo.svg" : "/icons/logo_positivo.svg"}
        alt="Teller"
        width={64}
        height={32}
      />
    </Link>
  );
}
