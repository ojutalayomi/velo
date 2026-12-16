import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Follow requests",
  description: "Approve or turn down the people who asked to follow your private account.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
