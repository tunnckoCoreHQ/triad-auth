import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

const box =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 px-4 text-sm font-semibold tracking-wide uppercase transition-colors [&_svg]:size-4";

const buttonVariants = cva(
  "cursor-pointer disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-pending:cursor-wait",
  {
    variants: {
      variant: {
        default: [box, "bg-primary text-primary-foreground hover:bg-foreground"],
        outline: [box, "border-border text-foreground hover:border-foreground border"],
        destructive: [
          box,
          "border-destructive text-destructive hover:bg-destructive hover:text-primary-foreground border",
        ],
        danger: [box, "bg-destructive text-primary-foreground hover:bg-foreground"],
        // Text or a router link that an agent can press. Its className lays it out.
        link: "",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ButtonPrimitive> & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive className={cn(buttonVariants({ variant, className }))} {...props} />;
}

export { Button, buttonVariants };
