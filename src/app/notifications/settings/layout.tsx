import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Notification settings",
  description: "Choose which alerts Velo sends you, and when.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
