import { ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

type BoxButtonProps = {
  icon: React.ReactNode;
  titleText: string;
  secondaryText?: string;
};

export function BoxButton({ icon, titleText, secondaryText }: BoxButtonProps) {
  return (
    <Card className="transition shadow-sm hover:shadow-md">
      <CardContent className="flex items-center gap-4 py-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          {icon}
        </div>
        <div className="flex-1">
          <p className="text-base font-semibold">{titleText}</p>
          {secondaryText && (
            <p className="text-sm text-muted-foreground">{secondaryText}</p>
          )}
        </div>
        <ChevronRight
          className="h-7 w-7 text-black"
          aria-label={`Ver ${titleText}`}
        />
      </CardContent>
    </Card>
  );
}
