import {
  CheckboxGroup as CheckboxGroupPrimitive,
  CheckboxIndicator,
  Checkbox as CheckboxPrimitive,
} from "@ui-sdk/react/checkbox";
import { cn } from "cn";
import * as React from "react";

function CheckboxGroup({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxGroupPrimitive>) {
  return <CheckboxGroupPrimitive className={cn(className)} {...props} />;
}

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive>) {
  return (
    <CheckboxPrimitive
      className={cn(
        "group border-muted-foreground data-[checked]:border-primary data-[indeterminate]:border-primary relative grid size-5 shrink-0 cursor-pointer place-items-center border after:absolute after:-inset-3",
        className,
      )}
      {...props}
    >
      <CheckboxIndicator className="bg-primary size-2.5 group-data-[indeterminate]:h-0.5" />
    </CheckboxPrimitive>
  );
}

export { Checkbox, CheckboxGroup };
