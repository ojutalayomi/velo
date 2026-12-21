import type { Metadata } from "next";
import AuditLog from "./AuditLog";
import { AdminPage } from "../ui";

export const metadata: Metadata = {
  title: "Admin · Audit log",
  description: "Review admin activity.",
  robots: { index: false, follow: false },
};

export default function AuditPage() {
  return (
    <AdminPage title="Audit log" description="Everything admins have done.">
      <AuditLog />
    </AdminPage>
  );
}
