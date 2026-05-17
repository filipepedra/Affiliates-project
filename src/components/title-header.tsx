"use client";

import type { ReactNode } from "react";
import { ArrowLeft, DotsThreeVertical, Plus } from "@phosphor-icons/react";
import type { Icon, IconProps } from "@phosphor-icons/react";
import { CircularIconButton } from "@/components/circular-icon-button";

type TitleHeaderIconButtonConfig = {
  ariaLabel: string;
  icon: Icon;
  iconClassName?: string;
  iconSize?: IconProps["size"];
  iconWeight?: IconProps["weight"];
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

function getHeaderIconSize(icon: Icon): IconProps["size"] | undefined {
  if (icon === Plus) {
    return 22;
  }

  return undefined;
}

function getHeaderIconWeight(icon: Icon): IconProps["weight"] | undefined {
  if (icon === DotsThreeVertical) {
    return "bold";
  }

  return undefined;
}

export function TitleHeader({
  titleText,
  backButtonFunction,
  menuButtonFunction,
  menuButtonAriaLabel = "Abrir menu",
  rightIconButton,
  rightAction,
}: TitleHeaderProps) {
  return (
    <div className="relative mt-2 flex min-h-8 w-full items-center justify-between">
      <div className="flex min-w-8 items-center justify-start">
        {backButtonFunction && (
          <CircularIconButton
            onClick={backButtonFunction}
            aria-label="Voltar"
            icon={ArrowLeft}
          />
        )}
      </div>
      <h1 className="pointer-events-none absolute left-1/2 max-w-[calc(100%_-_6rem)] -translate-x-1/2 truncate text-center text-2xl font-medium">
        {titleText}
      </h1>
      <div className="flex min-w-8 items-center justify-end">
        {rightIconButton ? (
          <CircularIconButton
            onClick={rightIconButton.onClick}
            aria-label={rightIconButton.ariaLabel}
            icon={rightIconButton.icon}
            iconClassName={rightIconButton.iconClassName}
            iconSize={
              rightIconButton.iconSize ??
              getHeaderIconSize(rightIconButton.icon)
            }
            iconWeight={
              rightIconButton.iconWeight ??
              getHeaderIconWeight(rightIconButton.icon)
            }
          />
        ) : rightAction ? (
          rightAction
        ) : menuButtonFunction ? (
          <CircularIconButton
            onClick={menuButtonFunction}
            aria-label={menuButtonAriaLabel}
            icon={DotsThreeVertical}
            iconWeight={getHeaderIconWeight(DotsThreeVertical)}
          />
        ) : null}
      </div>
    </div>
  );
}
