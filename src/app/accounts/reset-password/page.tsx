import type { Metadata } from "next";
import { Suspense } from "react";

import ResetPassword from "../../../components/ResetPassword";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Choose a new password for your OyaGist account.",
  robots: { index: false, follow: false },
  // The link carries a one-time secret: never pass it on to another site as a Referer.
  referrer: "no-referrer",
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ResetPassword />
    </Suspense>
  );
}
