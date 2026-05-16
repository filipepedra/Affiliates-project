"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type CircularIconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  children: ReactNode;
};

const CircularIconButton = forwardRef<
  HTMLButtonElement,
  CircularIconButtonProps
>(({ children, className, type = "button", ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(
      "group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-white shadow-teller-minimal transition-shadow hover:shadow-teller-hover-strong",
      className
    )}
    {...props}
  >
    {children}
  </button>
));
CircularIconButton.displayName = "CircularIconButton";

export { CircularIconButton };
