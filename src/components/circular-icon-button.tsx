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
        "group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
