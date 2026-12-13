import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../utils";
const styles = cva(
  "inline-flex items-center justify-center gap-2 font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default: "primary",
        outline: "outlineBtn",
        ghost: "ghost",
        danger: "danger",
      },
      size: { default: "btn", icon: "iconBtn" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);
export function Button({ asChild, variant, size, className, ...props }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={cn(styles({ variant, size }), className)}
      {...props}
    />
  );
}
