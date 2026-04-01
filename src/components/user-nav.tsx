"use client";

import { useState } from "react";
import { useUser, useClerk } from "@clerk/nextjs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import {
  Settings,
  LogOut,
  Unplug,
  Headphones,
  Calendar,
  SquareDivide,
  BellRing,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { MonthStartSettings } from "@/components/month-start-settings";
import { WhatsAppNotificationSettings } from "@/components/whatsapp-notification-settings";
import { emitWebLogoutIntent } from "@/lib/mobile-bridge-events";

export function UserNav() {
  const { user } = useUser();
  const { signOut, openUserProfile } = useClerk();
  const router = useRouter();
  const [showMonthStartSettings, setShowMonthStartSettings] = useState(false);
  const [showNotificationSettings, setShowNotificationSettings] =
    useState(false);

  if (!user) return null;

  const handleSignOut = async () => {
    emitWebLogoutIntent("user");
    await signOut();
  };

  const handleManageAccount = () => {
    openUserProfile();
  };

  const handleOpenFinance = () => {
    router.push("/conexoes-bancos");
  };

  const handleSupport = () => {
    window.open(
      "https://wa.me/5511932114463?text=Oi,%20preciso%20de%20ajuda%20com%20o%20Teller%20",
      "_blank"
    );
  };

  const handleMonthStart = () => {
    setShowMonthStartSettings(true);
  };

  const handleExpenseSplitting = () => {
    router.push("/split-group");
  };

  const handleNotificationSettings = () => {
    setShowNotificationSettings(true);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="relative h-8 w-8 rounded-full">
            <Avatar className="h-8 w-8">
              <AvatarImage src={user.imageUrl} alt={user.fullName || ""} />
              <AvatarFallback>
                {user.firstName?.charAt(0) ||
                  user.emailAddresses[0]?.emailAddress.charAt(0) ||
                  "U"}
              </AvatarFallback>
            </Avatar>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="pt-9 pb-4 px-6 min-w-[250px] rounded-xl"
          align="end"
          forceMount
        >
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col items-center space-y-3 text-center pb-2">
              <Avatar className="h-16 w-16">
                <AvatarImage src={user.imageUrl} alt={user.fullName || ""} />
                <AvatarFallback>
                  {user.firstName?.charAt(0) ||
                    user.emailAddresses[0]?.emailAddress.charAt(0) ||
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-col space-y-1.5">
                <p className="text-base font-medium leading-none">
                  {user.fullName || user.firstName || "Usuário"}
                </p>
                <p className="text-xs leading-none text-muted-foreground">
                  {user.primaryEmailAddress?.emailAddress}
                </p>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleManageAccount}
            className="cursor-pointer py-3"
          >
            <Settings className="mr-2 h-4 w-4" />
            <span>Gerenciar conta</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleOpenFinance}
            className="cursor-pointer py-3"
          >
            <Unplug className="mr-2 h-4 w-4" />
            <span>Conexões bancos</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleMonthStart}
            className="cursor-pointer py-3"
          >
            <Calendar className="mr-2 h-4 w-4" />
            <span>Início do mês</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleNotificationSettings}
            className="cursor-pointer py-3"
          >
            <BellRing className="mr-2 h-4 w-4" />
            <span>Notificacoes</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleExpenseSplitting}
            className="cursor-pointer py-3"
          >
            <SquareDivide className="mr-2 h-4 w-4" />
            <span>Dividir gastos</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleSupport}
            className="cursor-pointer py-3"
          >
            <Headphones className="mr-2 h-4 w-4" />
            <span>Suporte</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={handleSignOut}
            className="cursor-pointer py-3"
          >
            <LogOut className="mr-2 h-4 w-4" />
            <span>Sair</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Drawer
        open={showNotificationSettings}
        onOpenChange={setShowNotificationSettings}
      >
        <DrawerContent className="max-h-[90vh]">
          <DrawerHeader className="pt-9 text-center">
            <DrawerTitle className="pb-6 text-center">Notificacoes</DrawerTitle>
            <DrawerDescription className="text-left">
              Configure o celular de fallback e a permissao de notificacoes no
              WhatsApp
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-auto max-h-[calc(90vh-80px)]">
            <WhatsAppNotificationSettings />
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer
        open={showMonthStartSettings}
        onOpenChange={setShowMonthStartSettings}
      >
        <DrawerContent className="max-h-[90vh]">
          <DrawerHeader className="pt-9 text-center">
            <DrawerTitle className="pb-6 text-center">
              Início do mês
            </DrawerTitle>
            <DrawerDescription className="text-left">
              Configure qual dia do mês será considerado como início para seus
              relatórios financeiros
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-auto max-h-[calc(90vh-80px)]">
            <MonthStartSettings
              onClose={() => setShowMonthStartSettings(false)}
            />
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
