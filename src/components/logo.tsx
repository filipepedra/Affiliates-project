import Image from "next/image";
import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center space-x-2">
      <Image
        src="/icons/logo_positivo.svg"
        alt="Teller"
        width={64}
        height={32}
      />
    </Link>
  );
}
