"use client";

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
import { Settings, LogOut, User, Unplug, Headphones } from "lucide-react";
import { useRouter } from "next/navigation";

export function UserNav() {
  const { user } = useUser();
  const { signOut, openUserProfile } = useClerk();
  const router = useRouter();

  if (!user) return null;

  const handleSignOut = () => {
    signOut();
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

  return (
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
  );
}
