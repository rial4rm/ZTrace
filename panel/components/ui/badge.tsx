import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-primary/30 bg-primary/20 text-primary-foreground shadow-sm hover:bg-primary/25",
        secondary: "border-white/10 bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive: "border-red-500/30 bg-red-500/20 text-red-200 shadow-sm hover:bg-red-500/25",
        outline: "text-foreground",
        success: "border-transparent bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
        warning: "border-transparent bg-amber-500/20  text-amber-400  border-amber-500/30",
        danger:  "border-transparent bg-red-500/20    text-red-400    border-red-500/30",
        blue:    "border-transparent bg-blue-500/20   text-blue-400   border-blue-500/30",
        purple:  "border-transparent bg-violet-500/20 text-violet-400 border-violet-500/30",
        orange:  "border-transparent bg-orange-500/20 text-orange-400 border-orange-500/30",
        cyan:    "border-transparent bg-cyan-500/20   text-cyan-400   border-cyan-500/30",
        muted:   "border-white/10 bg-muted/50 text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
