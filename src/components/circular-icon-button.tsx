"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type CircularIconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  children: ReactNode;
};

export function CircularIconButton({
  children,
  className,
  type = "button",
  ...props
}: CircularIconButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "group teller-minimal-shadow inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-white transition-shadow hover:teller-hover-shadow-strong",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
