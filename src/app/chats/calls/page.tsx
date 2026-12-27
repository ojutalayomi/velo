import type { Metadata } from "next";

import CallHistory from "./CallHistory";

export const metadata: Metadata = { title: "Calls" };

export default function CallsPage() {
  return <CallHistory />;
}
