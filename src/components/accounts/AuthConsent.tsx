import Link from "next/link";

import { cn } from "@/lib/utils";

/** The line under sign-in and sign-up buttons. */
export function AuthConsent({ className, tone = "auto" }: { className?: string; tone?: "auto" | "light" }) {
  const link = cn("font-medium underline-offset-2 hover:underline", tone === "light" ? "text-white" : "text-foreground");
  return (
    <p className={cn("text-center text-xs leading-relaxed", tone === "light" ? "text-white/60" : "text-muted-foreground", className)}>
      By continuing you agree to the{" "}
      <Link href="/terms" className={link}>
        Terms of service
      </Link>{" "}
      and{" "}
      <Link href="/privacy" className={link}>
        Privacy Policy
      </Link>
      .
    </p>
  );
}
