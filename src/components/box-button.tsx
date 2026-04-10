import { ChevronRight } from "lucide-react";

type BoxButtonProps = {
  icon: React.ReactNode;
  titleText: string;
  secondaryText?: string;
};

export function BoxButton({ icon, titleText, secondaryText }: BoxButtonProps) {
  return (
    <div className="rounded-xl border bg-card text-card-foreground shadow-soft transition hover:shadow-md">
      <div className="flex items-center gap-4 py-4 pl-4 pr-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          {icon}
        </div>
        <div className="flex-1">
          <p className="text-base font-medium">{titleText}</p>
          {secondaryText && (
            <p className="text-sm text-muted-foreground">{secondaryText}</p>
          )}
        </div>
        <ChevronRight
          className="h-7 w-7 text-black"
          aria-label={`Ver ${titleText}`}
        />
      </div>
    </div>
  );
}
