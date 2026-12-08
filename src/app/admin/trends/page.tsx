import type { Metadata } from "next";
import TrendsAdmin from "./TrendsAdmin";

export const metadata: Metadata = {
  title: "Admin · Trends",
  description: "Choose what appears in Trending.",
  robots: { index: false, follow: false },
};

export default function TrendsPage() {
  // Room under the list on a phone, where the bottom bar sits over the end of the page.
  return (
    <div className="mx-auto max-w-4xl p-4 pb-24 md:pb-4">
      <h1 className="mb-4 text-2xl font-bold">Admin · Trends</h1>
      <TrendsAdmin />
    </div>
  );
}
