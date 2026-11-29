"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { authErrorMessage } from "@/lib/authErrorMessage";

function Message() {
  const code = useSearchParams()?.get("error") ?? null;
  return <p className="max-w-md px-6 text-center text-lg">{authErrorMessage(code)}</p>;
}

export default function AuthError() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-bold text-red-600">Couldn&apos;t sign you in</h1>
      <Suspense fallback={null}>
        <Message />
      </Suspense>
      <Link href="/accounts/login" className="underline">
        Back to sign in
      </Link>
    </div>
  );
}
