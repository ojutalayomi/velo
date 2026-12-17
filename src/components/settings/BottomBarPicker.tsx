"use client";
import { Check } from "lucide-react";
import React from "react";

import { Switch } from "@/components/settings/SettingsUI";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useBottomBarPrefs } from "@/hooks/useBottomBarPrefs";
import { BOTTOM_BAR_STYLES, type BottomBarStyle } from "@/lib/bottomBarStore";
import { cn } from "@/lib/utils";

/** A tiny drawing of each bar: five dots, with the second one active. */
function Preview({ style }: { style: BottomBarStyle }) {
  const dots = [0, 1, 2, 3, 4];
  return (
    <div
      aria-hidden
      className={cn(
        "relative flex h-12 items-center bg-gray-100 px-2 dark:bg-zinc-900",
        style === "floating" ? "mx-2 my-1 rounded-full" : "w-full rounded-lg",
        style === "indicator" && "border-t-2 border-t-transparent"
      )}
    >
      {style === "indicator" && <span className="absolute left-[20%] top-0 h-0.5 w-[20%] bg-brand" />}
      {dots.map((n) => {
        const active = n === 1;
        return (
          <span key={n} className="flex flex-1 items-center justify-center">
            {style === "pill" && active ? (
              <span className="flex h-6 w-11 items-center justify-center rounded-full bg-brand/20">
                <span className="size-3 rounded-full bg-brand" />
              </span>
            ) : (
              <span
                className={cn(
                  "size-3 rounded-full",
                  active ? "bg-brand" : "bg-gray-300 dark:bg-zinc-600",
                  style === "floating" && active && "ring-8 ring-black/5 dark:ring-white/10"
                )}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}

/** Choose the phone bottom bar. Shows at once; signed-in users get it on their other devices too. */
export default function BottomBarPicker({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { prefs, setPrefs } = useBottomBarPrefs();
  const tile =
    "relative flex flex-col gap-2 rounded-xl border-2 p-2 text-left transition-transform active:scale-95";

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Bottom bar</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            The navigation bar on your phone. The post button stays where it is.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="grid grid-cols-2 gap-3 px-4 pb-2 sm:px-0" role="radiogroup" aria-label="Bottom bar style">
          {BOTTOM_BAR_STYLES.map((option) => {
            const on = prefs.style === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`Bottom bar: ${option.label}`}
                onClick={() => setPrefs({ ...prefs, style: option.value })}
                className={cn(tile, on ? "border-brand" : "border-gray-200 dark:border-zinc-700")}
              >
                <Preview style={option.value} />
                <span>
                  <span className="block text-sm font-medium">{option.label}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{option.description}</span>
                </span>
                {on && (
                  <span className="absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-brand text-white">
                    <Check className="size-3.5" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 px-4 pb-4 pt-2 sm:px-0">
          <div>
            <p className="font-medium">Show labels</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {prefs.style === "pill"
                ? "The pill style always names the active tab."
                : "Put a name under every icon."}
            </p>
          </div>
          <Switch
            checked={prefs.labels}
            onChange={() => setPrefs({ ...prefs, labels: !prefs.labels })}
            label="Show labels"
            disabled={prefs.style === "pill"}
          />
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
