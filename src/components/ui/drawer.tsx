"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Drawer as DrawerPrimitive } from "vaul";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type DrawerProps = React.ComponentProps<typeof DrawerPrimitive.Root>;

const Drawer = ({ shouldScaleBackground = true, ...props }: DrawerProps) => (
  <DrawerPrimitive.Root
    shouldScaleBackground={shouldScaleBackground}
    {...props}
  />
);
Drawer.displayName = "Drawer";

const DrawerTrigger = DrawerPrimitive.Trigger;

const DrawerPortal = DrawerPrimitive.Portal;

const DrawerClose = DrawerPrimitive.Close;

const DrawerOverlay = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-50 bg-black/80", className)}
    {...props}
  />
));
DrawerOverlay.displayName = DrawerPrimitive.Overlay.displayName;

type DrawerStickyAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
};

type DrawerContentProps = React.ComponentPropsWithoutRef<
  typeof DrawerPrimitive.Content
> & {
  stickyAction?: DrawerStickyAction;
  stickyFooter?: React.ReactNode;
  stickyFooterAnimationKey?: React.Key;
};

const DrawerContent = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Content>,
  DrawerContentProps
>(
  (
    {
      className,
      children,
      stickyAction,
      stickyFooter,
      stickyFooterAnimationKey,
      ...props
    },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const shouldRenderStickyFooter = Boolean(stickyFooter || stickyAction);
    const previousShouldRenderStickyFooterRef = React.useRef(false);
    const hadStickyFooterPreviously =
      previousShouldRenderStickyFooterRef.current;
    const shouldAnimateStickyFooterContainer =
      shouldRenderStickyFooter && !hadStickyFooterPreviously;

    React.useEffect(() => {
      previousShouldRenderStickyFooterRef.current = shouldRenderStickyFooter;
    }, [shouldRenderStickyFooter]);

    const stickyFooterContent = stickyFooter ? (
      stickyFooter
    ) : stickyAction ? (
      <Button
        data-testid="drawer-sticky-action"
        className="w-full"
        onClick={stickyAction.onClick}
        disabled={Boolean(stickyAction.disabled || stickyAction.loading)}
      >
        {stickyAction.loading ? (
          <>
            <Spinner
              data-testid="drawer-sticky-action-spinner"
              size="sm"
              className="text-white"
            />
            <span className="sr-only">Carregando...</span>
          </>
        ) : (
          <span>{stickyAction.label}</span>
        )}
      </Button>
    ) : null;

    return (
      <DrawerPortal>
        <DrawerOverlay />
        <DrawerPrimitive.Content
          ref={ref}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mt-24 flex h-auto flex-col rounded-t-[10px] border bg-background px-4 md:px-[10%] lg:px-[30%]",
            className
          )}
          {...props}
        >
          <div className="mx-auto mt-4 h-[0.3rem] w-[36px] rounded-full bg-zinc-200" />
          {children}
          <AnimatePresence initial={false}>
            {shouldRenderStickyFooter ? (
              <motion.div
                key="drawer-sticky-footer"
                data-testid="drawer-sticky-footer"
                className="w-full shrink-0 border-t bg-background px-6 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] md:px-[10%] lg:px-[30%]"
                initial={
                  shouldAnimateStickyFooterContainer
                    ? { opacity: 0, y: prefersReducedMotion ? 0 : 16 }
                    : false
                }
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.22, ease: "easeOut" },
                }}
                exit={{
                  opacity: 0,
                  y: prefersReducedMotion ? 0 : -12,
                  transition: prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: "easeOut" },
                }}
              >
                {stickyFooterAnimationKey !== undefined ? (
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={`drawer-sticky-footer-content-${String(stickyFooterAnimationKey)}`}
                      initial={{ opacity: 0 }}
                      animate={{
                        opacity: 1,
                        transition: prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.24, ease: "easeOut" },
                      }}
                      exit={{
                        opacity: 0,
                        transition: prefersReducedMotion
                          ? { duration: 0 }
                          : { duration: 0.18, ease: "easeOut" },
                      }}
                    >
                      {stickyFooterContent}
                    </motion.div>
                  </AnimatePresence>
                ) : (
                  stickyFooterContent
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </DrawerPrimitive.Content>
      </DrawerPortal>
    );
  }
);
DrawerContent.displayName = "DrawerContent";

const DrawerHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("grid gap-1.5 py-4 text-center", className)} {...props} />
);
DrawerHeader.displayName = "DrawerHeader";

const DrawerFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("mt-auto flex flex-col gap-2 py-4", className)}
    {...props}
  />
);
DrawerFooter.displayName = "DrawerFooter";

const DrawerTitle = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
));
DrawerTitle.displayName = DrawerPrimitive.Title.displayName;

const DrawerDescription = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DrawerDescription.displayName = DrawerPrimitive.Description.displayName;

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
