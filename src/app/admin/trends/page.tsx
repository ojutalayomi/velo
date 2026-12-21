import type { Metadata } from "next";
import TrendsAdmin from "./TrendsAdmin";
import { AdminPage } from "../ui";

export const metadata: Metadata = {
  title: "Admin · Trends",
  description: "Choose what appears in Trending.",
  robots: { index: false, follow: false },
};

export default function TrendsPage() {
  return (
    <AdminPage title="Trends" description="Choose what appears in Trending.">
      <TrendsAdmin />
    </AdminPage>
  );
}
