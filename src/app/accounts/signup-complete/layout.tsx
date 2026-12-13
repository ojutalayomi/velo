import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Welcome to OyaGist",
  description: "Your OyaGist account is ready.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
