"use client";

import { MessageCircleMore } from "lucide-react";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { ChatInterface } from "@/components/chat-interface";

interface TellerButtonProps {
  className?: string;
}

export function TellerButton({ className = "" }: TellerButtonProps) {
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <button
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
          <img src="/icons/logo_negativo.svg" alt="Teller" className="h-6" />
        </button>
      </DrawerTrigger>
      <DrawerContent className="h-[90vh] md:h-[80vh]">
        <ChatInterface />
      </DrawerContent>
    </Drawer>
  );
}
