import type { Metadata } from "next";

import { AdminPage } from "../ui";
import VerificationAdmin from "./VerificationAdmin";

export const metadata: Metadata = {
  title: "Admin · Verification",
  description: "Review applications and set the packages.",
  robots: { index: false, follow: false },
};

export default function VerificationAdminPage() {
  return (
    <AdminPage title="Verification" description="Review who gets a badge, and set what it costs.">
      <VerificationAdmin />
    </AdminPage>
  );
}
