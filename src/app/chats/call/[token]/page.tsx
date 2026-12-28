import type { Metadata } from "next";

import JoinCall from "./JoinCall";

export const metadata: Metadata = {
  title: "Join a call",
  robots: { index: false, follow: false },
};

export default async function JoinCallPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <JoinCall key={token} token={token} />;
}
