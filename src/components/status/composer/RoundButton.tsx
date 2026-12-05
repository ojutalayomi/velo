import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/** The translucent round buttons floating over the composer's canvas: close, remove, add. */
export function RoundButton({
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full bg-black/40 text-white outline-hidden backdrop-blur-sm transition-colors hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white/70 active:bg-black/70 disabled:opacity-40",
        className
      )}
      {...props}
    />
  );
}
RoundButton.displayName = "RoundButton";
