import type { Metadata } from "next";
import ReportsQueue from "./ReportsQueue";
import { AdminPage } from "../ui";

export const metadata: Metadata = {
  title: "Admin · Reports",
  description: "Review user reports.",
  robots: { index: false, follow: false },
};

export default function ReportsPage() {
  return (
    <AdminPage title="Reports" description="Review what people have flagged.">
      <ReportsQueue />
    </AdminPage>
  );
}
