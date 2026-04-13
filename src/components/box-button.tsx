import * as React from "react";
import { ChevronRight } from "lucide-react";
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
    <div className="flex items-center gap-4 py-4 pl-4 pr-3">
      <div
        className="flex h-12 w-12 items-center justify-center rounded-full bg-muted"
        aria-hidden="true"
      >
        {icon}
      </div>
      <div className="flex-1">
        <p className="text-base font-medium">{titleText}</p>
        {secondaryText && (
          <p className="text-sm text-muted-foreground">{secondaryText}</p>
        )}
      </div>
      <ChevronRight
        className="h-7 w-7 text-muted-foreground"
        aria-hidden="true"
      />
    </div>
  );

  const sharedClassName = cn(
    "rounded-xl border bg-card text-card-foreground shadow-soft transition-shadow hover:shadow-md",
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
    <button
      className={sharedClassName}
      type={type ?? "button"}
      {...props}
    >
      {content}
    </button>
  );
}
