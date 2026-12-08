"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/admin", label: "Users" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/trends", label: "Trends" },
  { href: "/admin/announcements", label: "Announcements" },
  { href: "/admin/audit", label: "Audit log" },
];

export default function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="no-scrollbar mx-auto flex max-w-4xl gap-4 overflow-x-auto whitespace-nowrap border-b px-4 pt-4">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`pb-2 text-sm ${pathname === t.href ? "border-b-2 border-brand font-bold" : "text-gray-500"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
