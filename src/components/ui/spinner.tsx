import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

interface SpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: "sm" | "default" | "lg" | "xl";
  fullscreen?: boolean;
}

export function Spinner({
  size = "default",
  className,
  fullscreen = false,
  ...props
}: SpinnerProps) {
  const sizeClasses = {
    sm: "h-4 w-4",
    default: "h-8 w-8",
    lg: "h-12 w-12",
    xl: "h-16 w-16",
  };

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
        <div
          className={cn(
            "animate-spin text-muted-foreground",
            sizeClasses[size],
            className,
          )}
          {...props}
        >
          <Loader2 className="h-full w-full" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "animate-spin text-muted-foreground",
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      <Loader2 className="h-full w-full" />
    </div>
  );
}
