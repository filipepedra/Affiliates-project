import { cn } from "@/lib/utils";
import Image from "next/image";
import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center space-x-2">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-50">
        <Image src="/icons/logo.svg" alt="Teller" width={32} height={32} />
      </div>
      <span
        className={cn(
          "font-bold text-xl",
          // "hidden md:inline-block",
          "text-gray-900",
        )}
      >
        Teller
      </span>
    </Link>
  );
}
