"use client";

import { ArrowLeft, MoreVertical } from "lucide-react";

type TitleHeaderProps = {
  titleText: string;
  backButtonFunction?: () => void;
  menuButtonFunction?: () => void;
  menuButtonAriaLabel?: string;
};

export function TitleHeader({
  titleText,
  backButtonFunction,
  menuButtonFunction,
  menuButtonAriaLabel = "Abrir menu",
}: TitleHeaderProps) {
  return (
    <div className="mt-2 flex w-full items-center justify-between gap-3 lg:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3 lg:gap-4">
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
        <h1 className="min-w-0 truncate text-2xl font-semibold">{titleText}</h1>
      </div>
      {menuButtonFunction ? (
        <button
          type="button"
          onClick={menuButtonFunction}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-foreground transition hover:bg-muted"
          aria-label={menuButtonAriaLabel}
        >
          <MoreVertical className="h-6 w-6" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
