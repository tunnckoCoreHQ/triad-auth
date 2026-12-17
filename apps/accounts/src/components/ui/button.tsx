import { Slot } from "@radix-ui/react-slot";
import { Button as Control } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

export const buttonVariants = cva(
  "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 px-4 text-sm font-semibold tracking-wide uppercase transition-colors disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-pending:cursor-wait [&_svg]:size-4",
  {
    variants: {
      variant: {
        default: "bg-signal text-ink hover:bg-paper",
        outline: "border-rule text-paper hover:border-paper border",
        destructive: "border-danger text-danger hover:bg-danger hover:text-ink border",
        danger: "bg-danger text-ink hover:bg-paper",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

type Props = VariantProps<typeof buttonVariants> &
  (
    | ({ asChild: true } & ComponentProps<typeof Slot>)
    | ({ asChild?: false } & ComponentProps<typeof Control>)
  );

export function Button({ className, variant, ...props }: Props) {
  const classes = buttonVariants({ variant, className });
  if (props.asChild) {
    const { asChild: _asChild, ...attributes } = props;
    return <Slot className={classes} {...attributes} />;
  }

  const { asChild: _asChild, ...attributes } = props;
  return <Control className={classes} {...attributes} />;
}
