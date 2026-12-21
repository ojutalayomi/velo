import type { Metadata } from "next";
import AnnouncementsAdmin from "./AnnouncementsAdmin";
import { AdminPage } from "../ui";

export const metadata: Metadata = {
  title: "Admin · Announcements",
  description: "Manage announcements.",
  robots: { index: false, follow: false },
};

export default function AnnouncementsPage() {
  return (
    <AdminPage title="Announcements" description="Banners shown to everyone.">
      <AnnouncementsAdmin />
    </AdminPage>
  );
}
