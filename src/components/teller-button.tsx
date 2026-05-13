"use client";

import { MessageCircleMore } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState } from "react";
import { Drawer, DrawerContent } from "@/components/ui/drawer";

const AgentChatPage = dynamic(
  () =>
    import("@/components/agent-chat-page").then(module => module.AgentChatPage),
  { ssr: false }
);

interface TellerButtonProps {
  className?: string;
}

export function TellerButton({ className = "" }: TellerButtonProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [hasMountedAgent, setHasMountedAgent] = useState(false);

  const openDrawer = () => {
    setHasMountedAgent(true);
    setIsDrawerOpen(true);
  };

  const handleDrawerOpenChange = (open: boolean) => {
    setIsDrawerOpen(open);
    if (open) {
      setHasMountedAgent(true);
    }
  };

  return (
    <Drawer
      open={isDrawerOpen}
      onOpenChange={handleDrawerOpenChange}
      handleOnly
      repositionInputs={false}
    >
      <button
        onClick={openDrawer}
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
        {hasMountedAgent ? (
          <div
            aria-hidden={!isDrawerOpen}
            className="size-full"
            hidden={!isDrawerOpen}
          >
            <AgentChatPage
              api="/api/teller-agent"
              isOpen={isDrawerOpen}
              placeholder="Fale com a Teller"
            />
          </div>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}
