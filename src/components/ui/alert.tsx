'use client';

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import SccMascot, { type MascotMood } from "@/components/graphics/SccMascot";

const alertVariants = cva(
  "relative flex w-full items-start gap-3.5 overflow-hidden rounded-2xl border px-4 py-3.5 text-sm shadow-sm transition-colors",
  {
    variants: {
      variant: {
        default:
          "border-sky-200/80 bg-gradient-to-r from-sky-50/85 via-background to-background text-foreground dark:border-sky-500/25 dark:from-sky-950/30 dark:via-card dark:to-card",
        destructive:
          "border-rose-200/90 bg-gradient-to-r from-rose-50/90 via-rose-50/40 to-background text-rose-800 dark:border-rose-500/30 dark:from-rose-950/40 dark:via-rose-950/15 dark:to-card dark:text-rose-200",
        success:
          "border-emerald-200/90 bg-gradient-to-r from-emerald-50/90 via-emerald-50/40 to-background text-emerald-800 dark:border-emerald-500/30 dark:from-emerald-950/40 dark:via-emerald-950/15 dark:to-card dark:text-emerald-200",
        warning:
          "border-amber-200/90 bg-gradient-to-r from-amber-50/95 via-amber-50/45 to-background text-amber-900 dark:border-amber-500/30 dark:from-amber-950/40 dark:via-amber-950/15 dark:to-card dark:text-amber-200",
        info:
          "border-sky-200/90 bg-gradient-to-r from-sky-50/95 via-sky-50/45 to-background text-sky-900 dark:border-sky-500/30 dark:from-sky-950/40 dark:via-sky-950/15 dark:to-card dark:text-sky-200",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

type AlertVariant = NonNullable<VariantProps<typeof alertVariants>["variant"]>;

const MASCOT_MOOD: Record<AlertVariant, MascotMood> = {
  default: "info",
  destructive: "error",
  success: "success",
  warning: "warning",
  info: "info",
};

const BADGE_BG: Record<AlertVariant, string> = {
  default: "bg-sky-500/12 ring-sky-400/25",
  destructive: "bg-rose-500/12 ring-rose-400/25",
  success: "bg-emerald-500/12 ring-emerald-400/25",
  warning: "bg-amber-500/14 ring-amber-400/30",
  info: "bg-sky-500/12 ring-sky-400/25",
};

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  /** ปรับอารมณ์ตัวการ์ตูนเองได้ หากต้องการเจาะจงกว่าค่าเริ่มต้นของ variant */
  mascotMood?: MascotMood;
}

const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = "default", mascotMood, children, ...props }, ref) => {
    const resolvedVariant: AlertVariant = variant ?? "default";
    const mood = mascotMood ?? MASCOT_MOOD[resolvedVariant];
    return (
      <div
        ref={ref}
        role="alert"
        className={cn(alertVariants({ variant: resolvedVariant }), className)}
        {...props}
      >
        <span
          aria-hidden
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1",
            BADGE_BG[resolvedVariant]
          )}
        >
          <SccMascot mood={mood} variant="bust" className="h-10 w-10" />
        </span>
        <div className="min-w-0 flex-1 self-center">{children}</div>
      </div>
    );
  }
);
Alert.displayName = "Alert";

const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn("mb-1 font-display font-bold leading-snug tracking-tight", className)}
    {...props}
  />
));
AlertTitle.displayName = "AlertTitle";

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("text-sm leading-relaxed [&_p]:leading-relaxed", className)}
    {...props}
  />
));
AlertDescription.displayName = "AlertDescription";

export { Alert, AlertTitle, AlertDescription };
