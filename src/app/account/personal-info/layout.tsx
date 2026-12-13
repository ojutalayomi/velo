import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Personal information",
  description: "Update your name, email and other personal details on OyaGist.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
