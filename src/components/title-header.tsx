"use client";

import { ArrowLeft } from "lucide-react";

type TitleHeaderProps = {
  titleText: string;
  backButtonFunction?: () => void;
};

export function TitleHeader({
  titleText,
  backButtonFunction,
}: TitleHeaderProps) {
  return (
    <div className="mt-2 flex items-center gap-3 lg:gap-4">
      {backButtonFunction && (
        <button
          type="button"
          onClick={backButtonFunction}
          className="group inline-flex h-8 w-8 items-center justify-center rounded-full border border-muted-foreground/40 bg-white shadow-sm transition hover:border-muted-foreground/80"
          aria-label="Voltar"
        >
          <ArrowLeft
            size={24}
            className="text-black transition group-hover:text-primary"
            aria-hidden
          />
        </button>
      )}
      <h1 className="text-2xl font-semibold">{titleText}</h1>
    </div>
  );
}
