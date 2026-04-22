"use client";

import { MessageCircleMore } from "lucide-react";
import Image from "next/image";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { ChatInterface } from "@/components/chat-interface";
import { useCurrentUser } from "@/hooks/use-current-user";
import { toast } from "@/hooks/use-toast";
import { AccessLevel } from "@prisma/client";
import { useState } from "react";

interface TellerButtonProps {
  className?: string;
}

export function TellerButton({ className = "" }: TellerButtonProps) {
  const { user } = useCurrentUser();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const handleButtonClick = () => {
    // Se não é admin, mostrar toast e não abrir o drawer
    if (user?.accessLevel !== AccessLevel.ADMIN) {
      toast({
        title: "Em breve",
        description: "Esta funcionalidade estará disponível em breve!",
        duration: 3000,
        variant: "default",
      });
      return;
    }

    // Se é admin, abrir o drawer normalmente
    setIsDrawerOpen(true);
  };

  return (
    <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
      <button
        onClick={handleButtonClick}
        className={`
          flex
          justify-center
          items-center
          gap-2
          rounded-3xl
          bg-primary
          text-white
          font-semibold
          transition-all
          duration-200
          hover:opacity-90
          active:scale-95
          w-[70vw]
          max-w-[300px]
          py-3
          px-[70px]
          pr-[82px]
          ${className}
        `}
        style={{
          boxShadow:
            "-1px 2px 10px 0 rgba(0, 0, 0, 0.10), -1px 2px 10px 0 rgba(25, 66, 212, 0.40)",
        }}
      >
        <MessageCircleMore className="h-5 w-5 flex-shrink-0" />
        <Image
          src="/icons/logo_negativo.svg"
          alt="Teller"
          width={104}
          height={26}
          className="h-7 w-auto"
        />
      </button>
      <DrawerContent className="h-[90vh] md:h-[80vh]">
        <ChatInterface />
      </DrawerContent>
    </Drawer>
  );
}
