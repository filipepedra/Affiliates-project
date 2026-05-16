"use client";

import type { ReactNode } from "react";
import { ArrowLeft, MoreVertical } from "lucide-react";

type TitleHeaderIconButtonConfig = {
  ariaLabel: string;
  icon: ReactNode;
  onClick: () => void;
};

type TitleHeaderProps = {
  titleText: string;
  backButtonFunction?: () => void;
  menuButtonFunction?: () => void;
  menuButtonAriaLabel?: string;
  rightIconButton?: TitleHeaderIconButtonConfig;
  rightAction?: ReactNode;
};

export function TitleHeader({
  titleText,
  backButtonFunction,
  menuButtonFunction,
  menuButtonAriaLabel = "Abrir menu",
  rightIconButton,
  rightAction,
}: TitleHeaderProps) {
  return (
    <div className="mt-2 grid w-full grid-cols-[minmax(2rem,max-content)_minmax(0,1fr)_minmax(2rem,max-content)] items-center gap-3 lg:gap-4">
      <div className="flex min-w-0 items-center justify-start">
        {backButtonFunction && (
          <button
            type="button"
            onClick={backButtonFunction}
            className="group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80"
            aria-label="Voltar"
          >
            <ArrowLeft
              size={24}
              className="text-black transition group-hover:text-primary"
              aria-hidden
            />
          </button>
        )}
      </div>
      <h1 className="min-w-0 w-full truncate text-center text-2xl font-semibold">
        {titleText}
      </h1>
      <div className="flex min-w-0 items-center justify-end">
        {rightIconButton ? (
          <button
            type="button"
            onClick={rightIconButton.onClick}
            className="group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80"
            aria-label={rightIconButton.ariaLabel}
          >
            {rightIconButton.icon}
          </button>
        ) : rightAction ? (
          rightAction
        ) : menuButtonFunction ? (
          <button
            type="button"
            onClick={menuButtonFunction}
            className="group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80"
            aria-label={menuButtonAriaLabel}
          >
            <MoreVertical
              className="h-6 w-6 text-black transition group-hover:text-primary"
              aria-hidden
            />
          </button>
        ) : null}
      </div>
    </div>
  );
}
