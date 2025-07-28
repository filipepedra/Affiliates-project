import Image from "next/image";
import Link from "next/link";
import { useTheme } from "next-themes";

export function Logo({ linkToHome = true }: { linkToHome?: boolean }) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const LogoImage = (
    <Image
      src={isDark ? "/icons/logo_negativo.svg" : "/icons/logo_positivo.svg"}
      alt="Teller"
      width={64}
      height={32}
    />
  );

  if (linkToHome) {
    return (
      <Link href="/" className="flex items-center space-x-2">
        {LogoImage}
      </Link>
    );
  }

  return <div className="flex items-center space-x-2">{LogoImage}</div>;
}
