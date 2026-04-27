"use client";

import { useState } from "react";
import { MessageCircleMore } from "lucide-react";
import Image from "next/image";
import { AgentChatPage } from "@/components/agent-chat-page";
import { Drawer, DrawerContent } from "@/components/ui/drawer";

interface TellerButtonProps {
  className?: string;
}

export function TellerButton({ className = "" }: TellerButtonProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const handleButtonClick = () => {
    setIsDrawerOpen(true);
  };

  return (
    <Drawer
      open={isDrawerOpen}
      onOpenChange={setIsDrawerOpen}
      handleOnly
      repositionInputs={false}
    >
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
      <DrawerContent className="h-[90vh] px-0 [&>div:nth-child(2)]:!pb-6 md:h-[80vh] md:px-0 lg:px-0">
        <AgentChatPage
          api="/api/teller-agent"
          layout="drawer"
          isOpen={isDrawerOpen}
          placeholder="Fale com a Teller"
        />
      </DrawerContent>
    </Drawer>
  );
}
