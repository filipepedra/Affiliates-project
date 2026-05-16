"use client";

import { AlertTriangle, CheckCircle, Info } from "lucide-react";
import { XCircle as PhosphorXCircle } from "@phosphor-icons/react";
import { useToast } from "@/hooks/use-toast";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast";
import { cn } from "@/lib/utils";

const toastIconByVariant = {
  default: {
    icon: Info,
    iconClassName: "text-zinc-500",
  },
  destructive: {
    icon: PhosphorXCircle,
    iconClassName: "text-red-600",
  },
  success: {
    icon: CheckCircle,
    iconClassName: "text-emerald-600",
  },
  warning: {
    icon: AlertTriangle,
    iconClassName: "text-amber-600",
  },
} as const;

export function Toaster() {
  const { toasts } = useToast();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        const variant = props.variant ?? "default";
        const { icon: Icon, iconClassName } = toastIconByVariant[variant];

        return (
          <Toast key={id} {...props}>
            <div
              data-testid={`toast-layout-${id}`}
              className="flex w-full min-w-0 items-center gap-3 px-4 py-3"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-muted">
                <Icon
                  data-testid={`toast-icon-${variant}`}
                  className={cn("h-6 w-6", iconClassName)}
                />
              </span>
              <div
                data-testid={`toast-text-${id}`}
                className="min-w-0 flex-1 overflow-hidden"
              >
                {title && (
                  <ToastTitle className="truncate text-base font-medium leading-tight">
                    {title}
                  </ToastTitle>
                )}
                {description && (
                  <ToastDescription className="mt-0.5 line-clamp-3 leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                    {description}
                  </ToastDescription>
                )}
              </div>
            </div>
            {action}
            <ToastClose />
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}
