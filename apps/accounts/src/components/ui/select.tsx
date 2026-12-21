import * as SelectPrimitive from "@ui-sdk/react/select";
import { cn } from "cn";
import { ChevronDownIcon, CheckIcon } from "lucide-react";
import * as React from "react";

const Select = SelectPrimitive.Select;

function SelectValue({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectValue>) {
  return <SelectPrimitive.SelectValue className={cn("truncate", className)} {...props} />;
}

function SelectTrigger({
  className,
  icon = <ChevronDownIcon aria-hidden="true" />,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectTrigger>, "children"> & {
  children?: React.ReactNode;
  // Replaces the chevron, as a spinner does while a change is saved.
  icon?: React.ReactNode;
}) {
  return (
    <SelectPrimitive.SelectTrigger
      className={cn(
        "border-input bg-background hover:border-foreground flex min-h-11 w-full min-w-0 items-center justify-between gap-2 border px-3 text-left font-mono text-sm [&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {children}
      {icon}
    </SelectPrimitive.SelectTrigger>
  );
}

function SelectContent({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectContent>) {
  return (
    <SelectPrimitive.SelectContent
      className={cn(
        "border-border bg-popover text-popover-foreground w-max min-w-(--anchor-width) border p-1",
        className,
      )}
      {...props}
    />
  );
}

function SelectItem({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectItem>, "children"> & {
  children?: React.ReactNode;
}) {
  return (
    <SelectPrimitive.SelectItem
      className={cn(
        "data-highlighted:bg-accent flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3 text-sm",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.SelectItemText>
        {/* SelectItemText renders text only. Pass anything else as a function so it renders as written. */}
        {typeof children === "string" ? children : () => children}
      </SelectPrimitive.SelectItemText>
      <SelectPrimitive.SelectItemIndicator>
        <CheckIcon className="text-primary size-4" aria-hidden="true" />
      </SelectPrimitive.SelectItemIndicator>
    </SelectPrimitive.SelectItem>
  );
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
