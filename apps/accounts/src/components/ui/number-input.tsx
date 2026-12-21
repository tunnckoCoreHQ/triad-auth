import * as NumberInputPrimitive from "@ui-sdk/react/number-input";
import { cn } from "cn";
import { MinusIcon, PlusIcon } from "lucide-react";
import * as React from "react";

const NumberInput = NumberInputPrimitive.NumberInput;

const step =
  "grid size-11 cursor-pointer place-items-center hover:text-primary disabled:opacity-40";

function NumberInputGroup({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputPrimitive.NumberInputGroup>) {
  return (
    <NumberInputPrimitive.NumberInputGroup
      className={cn("border-input bg-background flex border", className)}
      {...props}
    />
  );
}

function NumberInputDecrement({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputPrimitive.NumberInputDecrement>) {
  return (
    <NumberInputPrimitive.NumberInputDecrement className={cn(step, className)} {...props}>
      <MinusIcon className="size-4" aria-hidden="true" />
    </NumberInputPrimitive.NumberInputDecrement>
  );
}

function NumberInputControl({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputPrimitive.NumberInputControl>) {
  return (
    <NumberInputPrimitive.NumberInputControl
      className={cn(
        "border-input w-20 border-x bg-transparent text-center font-mono outline-none",
        className,
      )}
      {...props}
    />
  );
}

function NumberInputIncrement({
  className,
  ...props
}: React.ComponentProps<typeof NumberInputPrimitive.NumberInputIncrement>) {
  return (
    <NumberInputPrimitive.NumberInputIncrement className={cn(step, className)} {...props}>
      <PlusIcon className="size-4" aria-hidden="true" />
    </NumberInputPrimitive.NumberInputIncrement>
  );
}

export {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
};
