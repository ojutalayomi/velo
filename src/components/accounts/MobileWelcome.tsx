"use client";

import Link from "next/link";

import { AuthConsent } from "@/components/accounts/AuthConsent";
import { AuthHero } from "@/components/accounts/AuthHero";
import { AuthSheet } from "@/components/accounts/AuthSheet";
import { GoogleButton } from "@/components/accounts/SocialButtons";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { PHONE_BLEED } from "./bleed";

/**
 * The first screen a signed-out visitor sees on a phone: who we are, then Create an account or
 * Log in. Log in opens the form (`?step=login`), keeping `backto` so they land where they were going.
 */
export function MobileWelcome({ loginHref, signupHref }: { loginHref: string; signupHref: string }) {
  return (
    <div className={cn(PHONE_BLEED, "flex min-h-dvh flex-col")}>
      <AuthHero size="large" title="Chat, share and gist with the people that matter." />
      <AuthSheet className="flex-none">
        <div className="flex flex-col gap-3">
          <Link
            href={signupHref}
            className={cn(buttonVariants(), "h-12 w-full bg-brand text-base font-semibold text-white hover:bg-brand/90")}
          >
            Create an account
          </Link>
          <Link
            href={loginHref}
            className={cn(buttonVariants({ variant: "outline" }), "h-12 w-full text-base font-semibold")}
          >
            Log in
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <hr className="flex-1 border-border/50" />
          <span className="text-[0.7rem] font-semibold uppercase tracking-widest text-muted-foreground">or</span>
          <hr className="flex-1 border-border/50" />
        </div>
        <GoogleButton className="h-12" />
        <AuthConsent />
      </AuthSheet>
    </div>
  );
}
