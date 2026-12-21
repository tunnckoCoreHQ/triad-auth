import { cn } from "cn";

import { Label } from "@/components/ui/label";

function Field({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="group" data-slot="field" className={cn("grid gap-2", className)} {...props} />;
}

function FieldLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  return (
    <Label
      data-slot="field-label"
      className={cn(
        "text-muted-foreground font-mono text-[0.7rem] tracking-widest uppercase",
        className,
      )}
      {...props}
    />
  );
}

export { Field, FieldLabel };
