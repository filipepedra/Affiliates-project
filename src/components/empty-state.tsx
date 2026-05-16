"use client";

import * as React from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: React.ReactNode;
  titleText: string;
  bodyText: string;
  ctaText?: string;
  ctaFunction?: () => void;
  ctaButtonProps?: Omit<ButtonProps, "onClick">;
};

export function EmptyState({
  icon,
  titleText,
  bodyText,
  ctaText,
  ctaFunction,
  ctaButtonProps,
}: EmptyStateProps) {
  const showCta = Boolean(ctaText) && Boolean(ctaFunction);
  const {
    className: ctaClassName,
    variant: ctaVariant = "ghost",
    ...restCtaButtonProps
  } = ctaButtonProps ?? {};

  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <span className="[&_svg]:h-8 [&_svg]:w-8">{icon}</span>
      </div>
      <h2 className="text-xl font-medium">{titleText}</h2>
      <p className="mt-2 max-w-sm text-base text-muted-foreground">
        {bodyText}
      </p>
      {showCta && (
        <div className="mt-6 flex justify-center">
          <Button
            onClick={ctaFunction}
            variant={ctaVariant}
            className={cn("text-primary", ctaClassName)}
            {...restCtaButtonProps}
          >
            {ctaText}
          </Button>
        </div>
      )}
    </div>
  );
}
