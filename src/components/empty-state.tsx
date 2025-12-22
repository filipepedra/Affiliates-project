"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";

type EmptyStateProps = {
  iconName: React.ReactNode;
  titleText: string;
  bodyText: string;
  ctaText?: string;
  ctaFunction?: () => void;
};

export function EmptyState({
  iconName,
  titleText,
  bodyText,
  ctaText,
  ctaFunction,
}: EmptyStateProps) {
  const showCta = Boolean(ctaText) && Boolean(ctaFunction);

  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <span className="text-2xl">{iconName}</span>
      </div>
      <h2 className="text-lg font-semibold">{titleText}</h2>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{bodyText}</p>
      {showCta && (
        <div className="mt-4 flex justify-center">
          <Button onClick={ctaFunction}>{ctaText}</Button>
        </div>
      )}
    </div>
  );
}
