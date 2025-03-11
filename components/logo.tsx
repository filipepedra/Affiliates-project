import Link from "next/link"

export function Logo() {
  return (
    <Link href="/" className="flex items-center space-x-2">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary">
        <span className="text-lg font-bold text-primary-foreground">OB</span>
      </div>
      <span className="font-bold text-xl hidden md:inline-block">OpenBank</span>
    </Link>
  )
}

