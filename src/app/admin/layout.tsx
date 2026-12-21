import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getAdminUser, hasAdminStepUp } from "@/lib/admin";
import { isTwoFactorEnabled } from "@/lib/twoFactor";

import AdminNav from "./AdminNav";
import StepUp from "./StepUp";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | OyaGist" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Non-admins get a 404 so the area's existence isn't revealed.
  const admin = await getAdminUser();
  if (!admin) notFound();

  // Admins must also have passed a recent passkey or authenticator-code check.
  if (!(await hasAdminStepUp(admin._id))) {
    return (
      <div className="h-screen max-h-screen w-full flex-1 overflow-auto bg-slate-50 dark:bg-black">
        <StepUp otpAvailable={await isTwoFactorEnabled(admin._id).catch(() => false)} />
      </div>
    );
  }

  return (
    <div className="h-screen max-h-screen w-full flex-1 overflow-auto bg-slate-50 dark:bg-black">
      <AdminNav />
      {children}
    </div>
  );
}
