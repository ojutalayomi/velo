import type { Metadata } from "next";
import { Suspense } from "react";

import EmailChangeLink from "../../../components/EmailChangeLink";

export const metadata: Metadata = {
  title: "Cancel email change",
  robots: { index: false, follow: false },
  // The link carries a one-time secret: never pass it on to another site as a Referer.
  referrer: "no-referrer",
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <EmailChangeLink mode="cancel" />
    </Suspense>
  );
}
