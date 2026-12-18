import { ArrowLeft } from "lucide-react";
/* eslint-disable @next/next/no-img-element -- the animated logo is an SVG with its own CSS animation */
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The top of every account screen on a phone: a dark brand surface with the animated logo.
 * `size="large"` is the welcome screen; `compact` leaves room for a form below it.
 */
export function AuthHero({
  size = "compact",
  backHref,
  onBack,
  title,
  children,
  className,
}: {
  size?: "large" | "compact";
  backHref?: string;
  onBack?: () => void;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const back = "absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 grid size-10 place-items-center rounded-full bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20";
  return (
    <div
      className={cn(
        "relative flex shrink-0 flex-col items-center justify-center overflow-hidden bg-zinc-950 px-6 text-center text-white",
        size === "large" ? "min-h-[46dvh] flex-1 pb-8 pt-[max(3rem,env(safe-area-inset-top))]" : "pb-10 pt-[max(2.75rem,env(safe-area-inset-top))]",
        className
      )}
    >
      <div className="pointer-events-none absolute -left-20 -top-24 size-80 rounded-full bg-brand/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-16 size-64 rounded-full bg-brand/15 blur-3xl" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{ backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1px)", backgroundSize: "26px 26px" }}
      />
      {backHref && (
        <Link href={backHref} aria-label="Back" className={back}>
          <ArrowLeft size={20} />
        </Link>
      )}
      {onBack && !backHref && (
        <button type="button" onClick={onBack} aria-label="Back" className={back}>
          <ArrowLeft size={20} />
        </button>
      )}
      <img
        src="/oyagist-animated/oyagist-logo-animated.svg"
        alt="OyaGist"
        className={cn("relative drop-shadow-xl", size === "large" ? "size-36" : "size-16")}
      />
      <span className={cn("relative mt-2 font-bold tracking-tight", size === "large" ? "text-4xl" : "text-2xl")}>
        Oya<span className="text-brand">Gist</span>
      </span>
      {title && <div className="relative mt-3 max-w-xs text-base text-white/70">{title}</div>}
      {children}
    </div>
  );
}
