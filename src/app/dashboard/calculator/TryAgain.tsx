"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

/** Re-asks the website for the calculator's choices. */
export default function TryAgain() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <button
      type="button"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-green px-5 text-sm font-bold text-ink transition-colors hover:bg-green-deep disabled:opacity-60"
    >
      {pending ? "Trying…" : "Try again"}
    </button>
  );
}
