import { Radio, RadioGroup as RadioGroupPrimitive, RadioIndicator } from "@ui-sdk/react/radio";
import { cn } from "cn";
import * as React from "react";

function RadioGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive>) {
  return <RadioGroupPrimitive className={cn("grid gap-2", className)} {...props} />;
}

function RadioGroupItem({ className, ...props }: React.ComponentProps<typeof Radio>) {
  return (
    <Radio
      className={cn(
        "border-border grid size-5 shrink-0 place-items-center rounded-full border",
        className,
      )}
      {...props}
    >
      <RadioIndicator className="bg-primary size-2.5 rounded-full" />
    </Radio>
  );
}

export { RadioGroup, RadioGroupItem };
