"use client";

import * as React from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { withAsChild } from "@/components/ui/as-child";
import { useBackToClose, type BackToCloseProps } from "@/hooks/useBackToClose";
import { cn } from "@/lib/utils";

function Popover({ backToClose, ...props }: PopoverPrimitive.Root.Props & BackToCloseProps) {
  return <PopoverPrimitive.Root {...props} {...useBackToClose(props, backToClose)} />;
}
const PopoverTrigger = withAsChild(PopoverPrimitive.Trigger, "PopoverTrigger");

type PopoverContentProps = PopoverPrimitive.Popup.Props &
  Pick<PopoverPrimitive.Positioner.Props, "side" | "sideOffset" | "align" | "alignOffset" | "anchor" | "collisionPadding">;

const PopoverContent = React.forwardRef<HTMLDivElement, PopoverContentProps>(
  ({ className, align = "center", sideOffset = 4, side, alignOffset, anchor, collisionPadding, ...props }, ref) => (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        align={align}
        side={side}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        anchor={anchor}
        collisionPadding={collisionPadding}
        className="z-50"
      >
        <PopoverPrimitive.Popup
          ref={ref}
          className={cn(
            "w-72 origin-(--transform-origin) rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden transition-[opacity,transform] duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
            className
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
);
PopoverContent.displayName = "PopoverContent";

/**
 * The small triangle that points at what opened the popover; it follows the side the popover lands on.
 * Put it directly in `PopoverContent`, which must then not scroll itself (that would cut it off).
 */
function PopoverArrow({ className, ...props }: Omit<PopoverPrimitive.Arrow.Props, "className"> & { className?: string }) {
  return (
    <PopoverPrimitive.Arrow
      data-slot="popover-arrow"
      className={cn(
        "size-3 rotate-45 border-border bg-popover",
        "data-[side=bottom]:-top-[6.5px] data-[side=bottom]:border-t data-[side=bottom]:border-l",
        "data-[side=top]:-bottom-[6.5px] data-[side=top]:border-r data-[side=top]:border-b",
        "data-[side=right]:-left-[6.5px] data-[side=right]:border-b data-[side=right]:border-l",
        "data-[side=left]:-right-[6.5px] data-[side=left]:border-t data-[side=left]:border-r",
        className
      )}
      {...props}
    />
  );
}

const PopoverTitle = PopoverPrimitive.Title;
const PopoverDescription = PopoverPrimitive.Description;

export { Popover, PopoverTrigger, PopoverContent, PopoverArrow, PopoverTitle, PopoverDescription };
