"use client";
import { BadgeCheck, Home } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

import { Button } from "@/components/ui/button";

function Success() {
  const router = useRouter();
  const organization = useSearchParams()?.get("for") === "organization";

  // An organization has a choice to make here, so it isn't moved on by itself.
  useEffect(() => {
    if (organization) return;
    const timer = setTimeout(() => router.push("/home"), 6000);
    return () => clearTimeout(timer);
  }, [organization, router]);

  return (
    <div className="dark:text-white">
      <div className="flex flex-col items-center justify-center gap-3 text-center">
        <BadgeCheck size={60} className="text-brand" />
        <h1>
          {organization
            ? "Your email is confirmed and your organization's account is ready."
            : "Your email has been successfully confirmed. You can proceed to the homepage."}
        </h1>
        {organization && (
          <>
            <p className="max-w-sm text-sm text-muted-foreground">
              Apply for verification to get a badge and the Organization label on your profile. Until we approve it, your
              account looks like any other.
            </p>
            <Button
              onClick={() => router.push("/account/verification")}
              className="rounded-lg bg-brand px-4 py-3 text-white hover:bg-tomatom"
            >
              Apply for verification
            </Button>
          </>
        )}
        <Button
          variant={organization ? "outline" : "default"}
          onClick={() => router.push("/home")}
          className={
            organization
              ? "rounded-lg px-4 py-3"
              : "flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-3 text-white hover:bg-tomatom focus:outline-hidden focus:ring-2 focus:ring-brand"
          }
        >
          <span>Go home</span>
          <Home size={20} />
        </Button>
      </div>
    </div>
  );
}

export default function SuccessPage() {
  return (
    <Suspense fallback={null}>
      <Success />
    </Suspense>
  );
}
