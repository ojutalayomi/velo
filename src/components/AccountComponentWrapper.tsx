import { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { PHONE_BLEED } from "./accounts/bleed";

import { AuthConsent } from "./accounts/AuthConsent";
import { AuthHero } from "./accounts/AuthHero";
import { AuthSheet } from "./accounts/AuthSheet";
import { GoogleButton } from "./accounts/SocialButtons";

const Wrapper = ({
  auth,
  header,
  body,
  backHref,
  className,
}: {
  auth?: "Sign in" | "Sign up";
  header?: ReactNode;
  body: ReactNode;
  /** Back arrow on the phone hero (the welcome screen for login, login for the rest). */
  backHref?: string;
  className?: string;
}) => {
  // One tree for every screen size (the form must exist once: ids, autofill and tests rely on it).
  // Below `sm` it is a dark hero with the form on a sheet; from `sm` up it is the familiar card.
  return (
    <div className={cn(PHONE_BLEED, "relative flex min-h-dvh w-full flex-col sm:min-h-0 sm:max-w-md sm:overflow-hidden sm:rounded-2xl sm:border sm:border-border/50 sm:bg-white sm:shadow-2xl dark:sm:border-white/8 dark:sm:bg-zinc-900", className)}>
      <AuthHero backHref={backHref} className="sm:hidden" />
      <div className="hidden h-1 w-full bg-linear-to-r from-brand/40 via-brand to-brand/40 sm:block" />

      <AuthSheet className="sm:gap-6 sm:px-7 sm:py-8">
        {/* Slot: page-level heading / subtitle / nav link */}
        {header && <div className="flex flex-col gap-1.5 max-sm:text-center">{header}</div>}

        {/* On phones: 16px text (stops iOS zooming into the field) and 48px touch targets. */}
        <div className="flex flex-col gap-4 max-sm:[&_button]:h-12 max-sm:[&_input]:h-12 max-sm:[&_input]:text-base">
          {auth ? (
            <>
              <GoogleButton className="max-sm:h-12" />
              <div className="flex items-center gap-3">
                <hr className="flex-1 border-border/50" />
                <span className="text-[0.7rem] font-semibold uppercase tracking-widest text-muted-foreground">
                  or {auth.toLowerCase()} with email
                </span>
                <hr className="flex-1 border-border/50" />
              </div>
            </>
          ) : null}
          {body}
        </div>

        <AuthConsent className="mt-auto pt-2 sm:hidden" />
      </AuthSheet>
    </div>
  );
};

export default Wrapper;
