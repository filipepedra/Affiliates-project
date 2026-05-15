"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Drawer as DrawerPrimitive } from "vaul";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type DrawerProps = React.ComponentProps<typeof DrawerPrimitive.Root>;
export type DrawerSaveState = {
  onSave: () => void;
  disabled: boolean;
  loading: boolean;
};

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
  title?: React.ReactNode;
  description?: React.ReactNode;
  titleIcon?: React.ReactNode;
  headerClassName?: string;
  titleClassName?: string;
  descriptionClassName?: string;
  titleIconBadgeClassName?: string;
  titleRowClassName?: string;
  contentAnimationKey?: React.Key;
  stickyAction?: DrawerStickyAction;
  stickyFooter?: React.ReactNode;
  stickyFooterAnimationKey?: React.Key;
};

const DrawerHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("grid gap-1.5 pt-12 pb-10 text-center", className)}
    {...props}
  />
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
    className={cn("text-lg font-medium leading-none", className)}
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

type DrawerSuccessStateProps = {
  icon: React.ReactNode;
  title: string;
  description: string;
  className?: string;
  contentClassName?: string;
  children?: React.ReactNode;
};

const DrawerSuccessState = ({
  icon,
  title,
  description,
  className,
  contentClassName,
  children,
}: DrawerSuccessStateProps) => (
  <div
    className={cn("relative px-6 pt-6 md:px-[10%] lg:px-[30%]", className)}
    data-testid="drawer-success-state"
  >
    <div
      className={cn("w-full", contentClassName)}
      data-testid="drawer-success-state-content"
    >
      <EmptyState icon={icon} titleText={title} bodyText={description} />
      {children}
    </div>
  </div>
);
DrawerSuccessState.displayName = "DrawerSuccessState";

const hasDrawerHeaderInChildrenTree = (children: React.ReactNode): boolean => {
  return React.Children.toArray(children).some(child => {
    if (!React.isValidElement(child)) {
      return false;
    }

    const childType = child.type as { displayName?: string };
    if (
      child.type === DrawerHeader ||
      childType.displayName === DrawerHeader.displayName
    ) {
      return true;
    }

    return hasDrawerHeaderInChildrenTree(child.props.children);
  });
};

const createsVerticalScroll = (element: HTMLElement): boolean => {
  if (typeof window === "undefined") {
    return false;
  }

  const className =
    typeof element.className === "string" ? element.className : "";
  const classNameTokens = className.split(/\s+/).filter(Boolean);

  if (
    classNameTokens.includes("overflow-y-auto") ||
    classNameTokens.includes("overflow-y-scroll") ||
    classNameTokens.includes("overflow-auto") ||
    classNameTokens.includes("overflow-scroll")
  ) {
    return true;
  }

  const computedStyle = window.getComputedStyle(element);
  return (
    computedStyle.overflowY === "auto" ||
    computedStyle.overflowY === "scroll" ||
    computedStyle.overflow === "auto" ||
    computedStyle.overflow === "scroll"
  );
};

const DrawerContent = React.forwardRef<
  React.ElementRef<typeof DrawerPrimitive.Content>,
  DrawerContentProps
>(
  (
    {
      className,
      children,
      title,
      description,
      titleIcon,
      headerClassName,
      titleClassName,
      descriptionClassName,
      titleIconBadgeClassName,
      titleRowClassName,
      contentAnimationKey,
      stickyAction,
      stickyFooter,
      stickyFooterAnimationKey,
      ...props
    },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const contentContainerRef = React.useRef<HTMLDivElement | null>(null);
    const [
      hasOverflowingScrollableDescendant,
      setHasOverflowingScrollableDescendant,
    ] = React.useState(false);
    const softDrawerResizeTransition = prefersReducedMotion
      ? { duration: 0 }
      : { duration: 0.38, ease: [0.22, 1, 0.36, 1] as const };
    const softDrawerFadeTransition = prefersReducedMotion
      ? { duration: 0 }
      : { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const };
    const shouldAnimateContent = contentAnimationKey !== undefined;
    const shouldRenderStickyFooter = Boolean(stickyFooter || stickyAction);
    const shouldReserveStickyFooterSpace =
      stickyFooterAnimationKey !== undefined;
    const shouldRenderStickyFooterContainer =
      shouldRenderStickyFooter || shouldReserveStickyFooterSpace;
    const hasAutoHeaderContent =
      title !== undefined || description !== undefined;
    const shouldShowTitleIcon = Boolean(title) && Boolean(titleIcon);
    const shouldAddBottomContentSpacing =
      !shouldRenderStickyFooter || !hasOverflowingScrollableDescendant;

    React.useEffect(() => {
      if (process.env.NODE_ENV === "production") {
        return;
      }

      if (titleIcon !== undefined && !title) {
        console.warn(
          "DrawerContent: `titleIcon` was provided without `title`. The icon will be ignored."
        );
      }

      if (hasAutoHeaderContent && hasDrawerHeaderInChildrenTree(children)) {
        console.warn(
          "DrawerContent: Avoid mixing auto-header props (`title`/`description`) with manual `DrawerHeader` in the same `DrawerContent`."
        );
      }
    }, [children, hasAutoHeaderContent, title, titleIcon]);

    React.useLayoutEffect(() => {
      if (!shouldRenderStickyFooter) {
        setHasOverflowingScrollableDescendant(false);
        return;
      }

      const contentContainer = contentContainerRef.current;
      if (!contentContainer) {
        setHasOverflowingScrollableDescendant(false);
        return;
      }

      let frameId: number | null = null;

      const measureOverflow = () => {
        const candidates = [contentContainer];

        const nextValue = candidates.some(element => {
          if (!createsVerticalScroll(element)) {
            return false;
          }

          return element.scrollHeight > element.clientHeight + 1;
        });

        setHasOverflowingScrollableDescendant(previousValue =>
          previousValue === nextValue ? previousValue : nextValue
        );
      };

      measureOverflow();

      const scheduleMeasurement = () => {
        if (frameId !== null) {
          window.cancelAnimationFrame(frameId);
        }

        frameId = window.requestAnimationFrame(() => {
          frameId = null;
          measureOverflow();
        });
      };

      scheduleMeasurement();

      if (typeof ResizeObserver === "undefined") {
        return () => {
          if (frameId !== null) {
            window.cancelAnimationFrame(frameId);
          }
        };
      }

      const resizeObserver = new ResizeObserver(() => {
        scheduleMeasurement();
      });

      resizeObserver.observe(contentContainer);

      window.addEventListener("resize", scheduleMeasurement);

      return () => {
        if (frameId !== null) {
          window.cancelAnimationFrame(frameId);
        }

        resizeObserver.disconnect();
        window.removeEventListener("resize", scheduleMeasurement);
      };
    }, [
      shouldRenderStickyFooter,
      contentAnimationKey,
      stickyFooterAnimationKey,
    ]);

    const stickyFooterContent = stickyFooter ? (
      stickyFooter
    ) : stickyAction ? (
      <Button
        data-testid="drawer-sticky-action"
        className="w-full disabled:bg-primary/60 disabled:text-primary-foreground disabled:opacity-100"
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

    const autoHeader =
      title !== undefined ? (
        <DrawerHeader className={headerClassName}>
          {shouldShowTitleIcon ? (
            <div
              className={cn(
                "flex items-center justify-center gap-3",
                titleRowClassName
              )}
            >
              <div
                aria-hidden="true"
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-full bg-muted",
                  titleIconBadgeClassName
                )}
              >
                {titleIcon}
              </div>
              <DrawerTitle className={titleClassName}>{title}</DrawerTitle>
            </div>
          ) : (
            <DrawerTitle className={titleClassName}>{title}</DrawerTitle>
          )}
        </DrawerHeader>
      ) : null;

    const contentWithAutoHeader = (
      <>
        {autoHeader}
        {description !== undefined ? (
          <DrawerDescription
            className={cn("pb-7 text-center", descriptionClassName)}
          >
            {description}
          </DrawerDescription>
        ) : null}
        {children}
      </>
    );

    return (
      <DrawerPortal>
        <DrawerOverlay />
        <DrawerPrimitive.Content
          ref={ref}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mt-24 flex h-auto flex-col rounded-t-[10px] border bg-background px-4 outline-none focus:outline-none focus-visible:outline-none md:px-[10%] lg:px-[30%]",
            className
          )}
          {...props}
        >
          <DrawerPrimitive.Handle
            className="mx-auto mt-4 rounded-full bg-zinc-200 outline-none focus:outline-none focus-visible:outline-none"
            style={{ height: "0.3rem", width: 36 }}
          />
          <motion.div
            ref={contentContainerRef}
            initial={false}
            transition={softDrawerResizeTransition}
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-hidden",
              shouldAddBottomContentSpacing && "pb-9"
            )}
          >
            {shouldAnimateContent ? (
              <AnimatePresence mode="wait">
                <motion.div
                  key={`drawer-content-${String(contentAnimationKey)}`}
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: 1,
                    transition: softDrawerFadeTransition,
                  }}
                  exit={{
                    opacity: 0,
                    transition: softDrawerFadeTransition,
                  }}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  {contentWithAutoHeader}
                </motion.div>
              </AnimatePresence>
            ) : (
              contentWithAutoHeader
            )}
          </motion.div>
          {shouldRenderStickyFooterContainer ? (
            <motion.div
              className="w-full shrink-0 overflow-hidden"
              initial={false}
              transition={softDrawerResizeTransition}
            >
              {shouldRenderStickyFooter ? (
                <div
                  data-testid="drawer-sticky-footer"
                  className="border-t bg-background px-6 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] md:px-[10%] lg:px-[30%]"
                >
                  {stickyFooterAnimationKey !== undefined ? (
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={`drawer-sticky-footer-content-${String(stickyFooterAnimationKey)}`}
                        initial={{ opacity: 0 }}
                        animate={{
                          opacity: 1,
                          transition: softDrawerFadeTransition,
                        }}
                        exit={{
                          opacity: 0,
                          transition: softDrawerFadeTransition,
                        }}
                      >
                        {stickyFooterContent}
                      </motion.div>
                    </AnimatePresence>
                  ) : (
                    stickyFooterContent
                  )}
                </div>
              ) : null}
            </motion.div>
          ) : null}
        </DrawerPrimitive.Content>
      </DrawerPortal>
    );
  }
);
DrawerContent.displayName = "DrawerContent";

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
  DrawerSuccessState,
};
