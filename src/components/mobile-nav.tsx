"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  // CreditCard,
  Wallet,
  // PieChart,
  // ArrowRightLeft,
  Receipt,
  MessageCircle,
} from "lucide-react";

export function MobileNav() {
  const pathname = usePathname();

  /* Attention: update grid-cols-X to be equivalent to number of routes */
  const routes = [
    {
      href: "/",
      icon: LayoutDashboard,
      label: "Início",
      active: pathname === "/",
    },
    {
      href: "/contas",
      icon: Wallet,
      label: "Contas",
      active: pathname === "/contas",
    },
    {
      href: "/extrato",
      icon: Receipt,
      label: "Extrato",
      active: pathname === "/extrato",
    },
    {
      href: "/assistente",
      icon: MessageCircle,
      label: "Assistente",
      active: pathname === "/assistente",
    },
    // {
    //   href: "/cartoes",
    //   icon: CreditCard,
    //   label: "Cartões",
    //   active: pathname === "/cartoes",
    // },
    // {
    //   href: "/pix",
    //   icon: ArrowRightLeft,
    //   label: "PIX",
    //   active: pathname === "/pix",
    // },
    // {
    //   href: "/categorias",
    //   icon: PieChart,
    //   label: "Categorias",
    //   active: pathname === "/categorias",
    // },
  ];

  return (
    <div className="fixed bottom-0 left-0 z-50 w-full h-16 bg-background border-t md:hidden safe-area-bottom">
      <div className={`grid h-full grid-cols-4`}>
        {routes.map(route => (
          <Link
            key={route.href}
            href={route.href}
            className={cn(
              "flex flex-col items-center justify-center p-2 text-xs",
              route.active
                ? "text-primary"
                : "text-muted-foreground hover:text-primary"
            )}
          >
            <route.icon className="h-5 w-5 mb-1" />
            <span>{route.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
