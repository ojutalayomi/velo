import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Edit profile",
  description: "Edit your OyaGist profile.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
