import type { Metadata } from "next";
import UsersAdmin from "../UsersAdmin";
import { AdminPage } from "../ui";

export const metadata: Metadata = {
  title: "Admin · Users",
  description: "Manage users.",
  robots: { index: false, follow: false },
};

export default function UsersPage() {
  return (
    <AdminPage title="Users" description="Search people, verify accounts, suspend when needed.">
      <UsersAdmin />
    </AdminPage>
  );
}
