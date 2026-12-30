"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/verification", label: "Verification" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/trends", label: "Trends" },
  { href: "/admin/announcements", label: "Announcements" },
  { href: "/admin/audit", label: "Audit log" },
];

export default function AdminNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav
      aria-label="Admin"
      className="no-scrollbar sticky top-0 z-10 border-b border-black/5 bg-white/85 backdrop-blur-md dark:border-white/10 dark:bg-zinc-950/85"
    >
      <div className="mx-auto flex max-w-4xl gap-1 overflow-x-auto whitespace-nowrap px-3 py-2">
        {tabs.map((t) => {
          const active = t.href === "/admin" ? pathname === t.href : pathname.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand ${
                active
                  ? "bg-brand/10 font-semibold text-brand"
                  : "text-gray-600 hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
