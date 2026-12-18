import type { Metadata } from "next";
import { Suspense } from "react";

import { AccountsWelcome } from "@/components/accounts/AccountsWelcome";

import AccountsLayout from "./clientComps";

export const metadata: Metadata = {
  title: "Welcome",
  description: "Sign up or log in to your OyaGist account.",
};

export default function Page() {
  return (
    <AccountsLayout>
      <Suspense fallback={null}>
        <AccountsWelcome />
      </Suspense>
    </AccountsLayout>
  );
}
