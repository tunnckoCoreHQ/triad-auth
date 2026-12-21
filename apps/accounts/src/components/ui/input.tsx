import { Input as InputPrimitive } from "@ui-sdk/react/input";
import { cn } from "cn";
import * as React from "react";

function Input({ className, type, ...props }: React.ComponentProps<typeof InputPrimitive>) {
  return (
    <InputPrimitive
      type={type}
      className={cn(
        "border-input bg-background placeholder:text-muted-foreground/60 focus-visible:border-foreground min-h-11 border px-3",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
