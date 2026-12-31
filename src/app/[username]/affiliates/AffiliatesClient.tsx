"use client";
import { AffiliateList } from "@/components/AffiliateList";
import { SettingsHeader } from "@/components/settings/SettingsUI";

/** The people a verified organization lists, with an address of its own (also open for private accounts). */
export default function AffiliatesClient({ username }: { username: string }) {
  return (
    <div className="h-screen max-h-screen w-full overflow-auto">
      <SettingsHeader title="Affiliates" backTo={`/${username}`} />
      <AffiliateList username={username} />
    </div>
  );
}
