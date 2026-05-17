"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import type { Icon, IconProps } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

type CircularIconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  icon: Icon;
  iconClassName?: string;
  iconSize?: IconProps["size"];
  iconWeight?: IconProps["weight"];
};

const CircularIconButton = forwardRef<
  HTMLButtonElement,
  CircularIconButtonProps
>(
  (
    {
      className,
      icon: IconComponent,
      iconClassName,
      iconSize = 24,
      iconWeight,
      type = "button",
      ...props
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-strong bg-white shadow-teller-minimal transition-shadow hover:shadow-teller-hover-strong",
        className
      )}
      {...props}
    >
      <IconComponent
        size={iconSize}
        weight={iconWeight}
        className={cn("text-black", iconClassName)}
        aria-hidden
      />
    </button>
  )
);
CircularIconButton.displayName = "CircularIconButton";

export { CircularIconButton };
