"use client";

import { MessageCircle } from "lucide-react";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";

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
            ${className}
          `}
          style={{
            padding: "10px 82px 10px 70px",
            boxShadow:
              "-1px 2px 10px 0 rgba(0, 0, 0, 0.10), -1px 2px 10px 0 rgba(25, 66, 212, 0.40)",
          }}
        >
          <MessageCircle className="h-5 w-5" />
          <span>Teller</span>
        </button>
      </DrawerTrigger>
      <DrawerContent>
        <div className="flex flex-col items-center justify-center h-full py-8">
          <p className="text-muted-foreground">
            Conteúdo do Teller em breve...
          </p>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
