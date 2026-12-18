"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { MobileWelcome } from "@/components/accounts/MobileWelcome";
import { accountLinks } from "@/lib/accountLinks";

/**
 * The page at /accounts: the welcome screen for phones. A wide screen has the login card, so a
 * visit from one goes straight on to /accounts/login (keeping `backto`).
 */
export function AccountsWelcome() {
  const router = useRouter();
  const backTo = useSearchParams()?.get("backto") ?? null;
  const links = accountLinks(backTo);

  useEffect(() => {
    if (window.matchMedia("(min-width: 640px)").matches) router.replace(links.login);
  }, [router, links.login]);

  return (
    <div className="contents sm:hidden">
      <MobileWelcome loginHref={links.login} signupHref={links.signup} />
    </div>
  );
}
