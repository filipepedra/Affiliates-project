"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";

export function MainNav() {
  const pathname = usePathname();

  const routes = [
    {
      href: "/",
      label: "Dashboard",
      active: pathname === "/",
    },
    {
      href: "/contas",
      label: "Contas",
      active: pathname === "/contas",
    },
    {
      href: "/extrato",
      label: "Extrato",
      active: pathname === "/extrato",
    },
    {
      href: "/assistente",
      label: "Assistente",
      active: pathname === "/assistente",
    },
    // {
    //   href: "/cartoes",
    //   label: "Cartões",
    //   active: pathname === "/cartoes",
    // },
    // {
    //   href: "/pix",
    //   label: "PIX",
    //   active: pathname === "/pix",
    // },
    // {
    //   href: "/categorias",
    //   label: "Categorias",
    //   active: pathname === "/categorias",
    // },
  ];

  return (
    <nav className="hidden md:flex items-center space-x-6 lg:space-x-8">
      <Logo />
      <div className="hidden gap-6 md:flex">
        {routes.map(route => (
          <Link
            key={route.href}
            href={route.href}
            className={cn(
              "flex items-center text-sm font-medium transition-colors hover:text-primary",
              route.active ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {route.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
