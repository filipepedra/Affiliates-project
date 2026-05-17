import * as React from "react";
import { CaretRight } from "@phosphor-icons/react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type BoxButtonProps = {
  href?: string;
  icon: React.ReactNode;
  titleText: string;
  secondaryText?: string;
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>;

export function BoxButton({
  href,
  icon,
  titleText,
  secondaryText,
  className,
  type,
  ...props
}: BoxButtonProps) {
  const content = (
    <div className="flex items-center gap-4 py-3 pl-4 pr-3">
      <div
        className="flex h-10 w-10 items-center justify-center rounded-full bg-muted"
        aria-hidden="true"
      >
        {icon}
      </div>
      <div className="flex-1">
        <p className="text-base font-medium leading-5">{titleText}</p>
        {secondaryText && (
          <p className="text-sm leading-5 text-muted-foreground">
            {secondaryText}
          </p>
        )}
      </div>
      <CaretRight
        className="h-6 w-6 text-muted-foreground"
        aria-hidden="true"
      />
    </div>
  );

  const sharedClassName = cn(
    "rounded-xl border bg-card text-card-foreground shadow-teller-minimal transition-shadow hover:shadow-teller-hover",
    "block w-full text-left",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    "disabled:pointer-events-none disabled:opacity-50",
    className
  );

  if (href) {
    return (
      <Link href={href} className={sharedClassName}>
        {content}
      </Link>
    );
  }

  return (
    <button className={sharedClassName} type={type ?? "button"} {...props}>
      {content}
    </button>
  );
}
